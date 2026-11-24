//! Cache em disco de blocos de tamanho fixo, com limite rígido e descarte LRU.
//!
//! Só blocos completos são gravados. A chave inclui a versão do conteúdo
//! (md5/headRevisionId), então um arquivo substituído no Drive nunca usa cache velho.

use bytes::Bytes;
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

pub const BLOCK_SIZE: u64 = 2 * 1024 * 1024;

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct BlockKey {
    pub file_id: String,
    pub version: String,
    pub index: u64,
}

impl BlockKey {
    pub fn new(file_id: &str, content_version: &str, index: u64) -> Self {
        let h = Sha256::digest(content_version.as_bytes());
        let version = h[..6].iter().map(|b| format!("{b:02x}")).collect();
        Self { file_id: sanitize(file_id), version, index }
    }
}

fn sanitize(id: &str) -> String {
    id.chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .collect()
}

struct Entry {
    size: u64,
    last_access: u64,
}

struct Index {
    entries: HashMap<BlockKey, Entry>,
    total: u64,
    limit: u64,
    clock: u64,
}

pub struct BlockCache {
    root: PathBuf,
    index: Mutex<Index>,
}

#[derive(Debug, serde::Serialize, Clone, Copy)]
pub struct CacheUsage {
    pub used_bytes: u64,
    pub limit_bytes: u64,
    pub blocks: usize,
}

impl BlockCache {
    /// Abre (ou cria) o cache e reconstrói o índice a partir do disco.
    pub fn open(root: impl Into<PathBuf>, limit: u64) -> std::io::Result<Self> {
        let root = root.into();
        std::fs::create_dir_all(root.join("blocks"))?;
        let mut found: Vec<(BlockKey, u64, std::time::SystemTime)> = Vec::new();
        for f in walk(&root.join("blocks")) {
            let rel: Vec<_> = f
                .strip_prefix(root.join("blocks"))
                .ok()
                .map(|p| p.iter().map(|s| s.to_string_lossy().into_owned()).collect())
                .unwrap_or_default();
            let meta = std::fs::metadata(&f);
            match (rel.as_slice(), meta) {
                ([fid, ver, name], Ok(m)) if name.ends_with(".blk") => {
                    if let Ok(idx) = name.trim_end_matches(".blk").parse() {
                        let key = BlockKey { file_id: fid.clone(), version: ver.clone(), index: idx };
                        found.push((key, m.len(), m.modified().unwrap_or(std::time::UNIX_EPOCH)));
                        continue;
                    }
                    let _ = std::fs::remove_file(&f);
                }
                // .tmp órfãos ou lixo
                _ => {
                    let _ = std::fs::remove_file(&f);
                }
            }
        }
        found.sort_by_key(|(_, _, t)| *t);
        let mut idx = Index { entries: HashMap::new(), total: 0, limit, clock: 0 };
        for (k, size, _) in found {
            idx.clock += 1;
            idx.total += size;
            idx.entries.insert(k, Entry { size, last_access: idx.clock });
        }
        let cache = Self { root, index: Mutex::new(idx) };
        cache.evict_to_limit();
        Ok(cache)
    }

    fn path(&self, k: &BlockKey) -> PathBuf {
        self.root
            .join("blocks")
            .join(&k.file_id)
            .join(&k.version)
            .join(format!("{}.blk", k.index))
    }

    pub async fn get(&self, k: &BlockKey) -> Option<Bytes> {
        {
            let mut idx = self.index.lock().unwrap();
            idx.clock += 1;
            let clock = idx.clock;
            idx.entries.get_mut(k)?.last_access = clock;
        }
        match tokio::fs::read(self.path(k)).await {
            Ok(v) => Some(Bytes::from(v)),
            Err(_) => {
                self.forget(k);
                None
            }
        }
    }

    pub fn contains(&self, k: &BlockKey) -> bool {
        self.index.lock().unwrap().entries.contains_key(k)
    }

    /// Grava um bloco completo. Retorna true se gravou.
    pub async fn put(&self, k: BlockKey, data: Bytes) -> bool {
        let size = data.len() as u64;
        {
            let idx = self.index.lock().unwrap();
            if idx.limit == 0 || size > idx.limit || idx.entries.contains_key(&k) {
                return false;
            }
        }
        let path = self.path(&k);
        let tmp = path.with_extension("tmp");
        if let Some(dir) = path.parent() {
            if tokio::fs::create_dir_all(dir).await.is_err() {
                return false;
            }
        }
        if tokio::fs::write(&tmp, &data).await.is_err() || tokio::fs::rename(&tmp, &path).await.is_err() {
            let _ = tokio::fs::remove_file(&tmp).await;
            return false;
        }
        {
            let mut idx = self.index.lock().unwrap();
            idx.clock += 1;
            let clock = idx.clock;
            if idx.entries.insert(k, Entry { size, last_access: clock }).is_none() {
                idx.total += size;
            }
        }
        self.evict_to_limit();
        true
    }

    fn forget(&self, k: &BlockKey) {
        let mut idx = self.index.lock().unwrap();
        if let Some(e) = idx.entries.remove(k) {
            idx.total -= e.size;
        }
    }

    fn evict_to_limit(&self) {
        let victims: Vec<BlockKey> = {
            let mut idx = self.index.lock().unwrap();
            if idx.total <= idx.limit {
                return;
            }
            let mut all: Vec<(u64, BlockKey, u64)> = idx
                .entries
                .iter()
                .map(|(k, e)| (e.last_access, k.clone(), e.size))
                .collect();
            all.sort_by_key(|(t, _, _)| *t);
            let mut out = Vec::new();
            for (_, k, size) in all {
                if idx.total <= idx.limit {
                    break;
                }
                idx.entries.remove(&k);
                idx.total -= size;
                out.push(k);
            }
            out
        };
        for k in victims {
            let p = self.path(&k);
            let _ = std::fs::remove_file(&p);
            // remove diretórios vazios (versão e arquivo)
            if let Some(d) = p.parent() {
                if std::fs::remove_dir(d).is_ok() {
                    if let Some(d2) = d.parent() {
                        let _ = std::fs::remove_dir(d2);
                    }
                }
            }
        }
    }

    pub fn set_limit(&self, limit: u64) {
        self.index.lock().unwrap().limit = limit;
        self.evict_to_limit();
    }

    pub fn clear(&self) -> std::io::Result<()> {
        {
            let mut idx = self.index.lock().unwrap();
            idx.entries.clear();
            idx.total = 0;
        }
        let blocks = self.root.join("blocks");
        if blocks.exists() {
            std::fs::remove_dir_all(&blocks)?;
        }
        std::fs::create_dir_all(&blocks)
    }

    pub fn usage(&self) -> CacheUsage {
        let idx = self.index.lock().unwrap();
        CacheUsage { used_bytes: idx.total, limit_bytes: idx.limit, blocks: idx.entries.len() }
    }

    /// Tamanho real em disco (para auditoria nos testes).
    pub fn disk_bytes(&self) -> u64 {
        walk(&self.root.join("blocks"))
            .iter()
            .filter_map(|p| std::fs::metadata(p).ok())
            .map(|m| m.len())
            .sum()
    }
}

fn walk(dir: &Path) -> Vec<PathBuf> {
    let mut out = Vec::new();
    let mut stack = vec![dir.to_path_buf()];
    while let Some(d) = stack.pop() {
        let Ok(rd) = std::fs::read_dir(&d) else { continue };
        for e in rd.flatten() {
            let p = e.path();
            if p.is_dir() {
                stack.push(p);
            } else {
                out.push(p);
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn respects_limit_and_lru() {
        let dir = std::env::temp_dir().join(format!("estudos-cache-test-{}", rand::random::<u32>()));
        let c = BlockCache::open(&dir, 3 * 100).unwrap();
        let blk = |i| BlockKey::new("f1", "md5", i);
        for i in 0..3 {
            assert!(c.put(blk(i), Bytes::from(vec![0u8; 100])).await);
        }
        // acessa o bloco 0 para ele ficar "recente"
        assert!(c.get(&blk(0)).await.is_some());
        assert!(c.put(blk(3), Bytes::from(vec![0u8; 100])).await);
        assert!(c.usage().used_bytes <= 300);
        assert!(c.contains(&blk(0)));
        assert!(!c.contains(&blk(1)), "o menos usado deveria sair");
        assert_eq!(c.disk_bytes(), 300);
        // reabrir reconstrói o índice
        drop(c);
        let c = BlockCache::open(&dir, 300).unwrap();
        assert_eq!(c.usage().blocks, 3);
        c.set_limit(100);
        assert_eq!(c.disk_bytes(), 100);
        c.clear().unwrap();
        assert_eq!(c.disk_bytes(), 0);
        let z = BlockCache::open(&dir, 0).unwrap();
        assert!(!z.put(blk(9), Bytes::from_static(b"x")).await, "limite 0 = sem cache");
        let _ = std::fs::remove_dir_all(&dir);
    }
}
