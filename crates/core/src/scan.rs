//! Varredura recursiva das pastas autorizadas, preservando a hierarquia.
//! Consulta vários pais por requisição e roda lotes em paralelo (limitado).

use crate::drive::{DriveClient, DriveFile, FOLDER_MIME, SHORTCUT_MIME};
use anyhow::Result;
use futures_util::stream::{self, StreamExt};
use serde::Serialize;
use std::collections::{HashMap, HashSet};

const PARENTS_PER_QUERY: usize = 25;
const PARALLEL_QUERIES: usize = 4;

#[derive(Debug, Clone, Serialize)]
pub struct ScannedItem {
    pub file: DriveFile,
    /// Caminho legível a partir da raiz selecionada, ex.: "Curso X/01 - Módulo/aula.mp4"
    pub path: String,
    pub depth: u32,
    /// ID do pai na árvore lógica (resolve atalhos).
    pub parent_id: Option<String>,
    pub via_shortcut: bool,
}

pub async fn scan(
    drive: &DriveClient,
    roots: &[String],
    mut progress: impl FnMut(usize, usize),
) -> Result<Vec<ScannedItem>> {
    let mut items = Vec::new();
    // pasta lógica -> (caminho, profundidade)
    let mut folder_path: HashMap<String, (String, u32)> = HashMap::new();
    let mut visited: HashSet<String> = HashSet::new();
    let mut frontier: Vec<String> = Vec::new();

    for id in roots {
        let f = drive.get_file(id).await?;
        folder_path.insert(f.id.clone(), (f.name.clone(), 0));
        visited.insert(f.id.clone());
        frontier.push(f.id.clone());
        items.push(ScannedItem { path: f.name.clone(), depth: 0, parent_id: None, via_shortcut: false, file: f });
    }

    while !frontier.is_empty() {
        let batches: Vec<Vec<String>> = frontier.chunks(PARENTS_PER_QUERY).map(|c| c.to_vec()).collect();
        frontier.clear();
        let results: Vec<Result<(Vec<String>, Vec<DriveFile>)>> = stream::iter(batches)
            .map(|batch| async move {
                let files = drive.list_children(&batch).await?;
                Ok((batch, files))
            })
            .buffer_unordered(PARALLEL_QUERIES)
            .collect()
            .await;

        let mut shortcut_targets: Vec<(DriveFile, String)> = Vec::new();
        for r in results {
            let (batch, files) = r?;
            let batch: HashSet<_> = batch.into_iter().collect();
            for f in files {
                let Some(parent) = f.parents.iter().find(|p| batch.contains(*p)).cloned() else { continue };
                let (ppath, pdepth) = folder_path[&parent].clone();
                let path = format!("{ppath}/{}", f.name);
                if f.mime_type == SHORTCUT_MIME {
                    shortcut_targets.push((f, parent));
                    continue;
                }
                if f.mime_type == FOLDER_MIME && visited.insert(f.id.clone()) {
                    folder_path.insert(f.id.clone(), (path.clone(), pdepth + 1));
                    frontier.push(f.id.clone());
                }
                items.push(ScannedItem { path, depth: pdepth + 1, parent_id: Some(parent), via_shortcut: false, file: f });
            }
        }

        // Resolve atalhos (protege contra ciclos via `visited`).
        for (sc, parent) in shortcut_targets {
            let Some(det) = &sc.shortcut_details else { continue };
            let target = match drive.get_file(&det.target_id).await {
                Ok(t) => t,
                Err(e) => {
                    // Sem nome nem id: só a ocorrência e o erro (que não carrega URL).
                    tracing::warn!("atalho inacessível ignorado na varredura: {e:#}");
                    continue;
                }
            };
            let (ppath, pdepth) = folder_path[&parent].clone();
            let path = format!("{ppath}/{}", sc.name);
            if target.is_folder() {
                if !visited.insert(target.id.clone()) {
                    continue;
                }
                folder_path.insert(target.id.clone(), (path.clone(), pdepth + 1));
                frontier.push(target.id.clone());
            }
            items.push(ScannedItem { path, depth: pdepth + 1, parent_id: Some(parent), via_shortcut: true, file: target });
        }
        let folders = items.iter().filter(|i| i.file.is_folder()).count();
        progress(items.len(), folders);
    }
    Ok(items)
}
