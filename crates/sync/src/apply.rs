//! Aplicação de mudanças da Drive API sobre um catálogo em memória.
//!
//! Regras (robustas aos pontos que a documentação do Google não especifica):
//! - `removed = true` (exclusão definitiva ou perda de acesso) ou `file.trashed = true`
//!   → o item e **toda a sua subárvore** saem do catálogo. Não dependemos de o Drive
//!   emitir mudanças para cada descendente.
//! - Item cujo pai atual está no catálogo → entra/atualiza. Se for uma pasta que ainda
//!   não estava no catálogo (criada, movida para dentro ou restaurada), sua subárvore é
//!   varrida, porque mover uma pasta não garante mudanças para os descendentes.
//! - Item que estava no catálogo e cujo pai atual não está → saiu da biblioteca:
//!   subárvore removida.
//! - Mudanças do mesmo arquivo: vale a última (o `file` traz o estado atual).
//! - Mudanças fora da biblioteca são ignoradas.

use crate::convert::to_item;
use crate::engine::SyncError;
use estudos_core::drive::{Change, DriveFile};
use estudos_store::CatalogItem;
use std::collections::{HashMap, HashSet};

pub(crate) fn dedupe_last(changes: Vec<Change>) -> Vec<Change> {
    let mut last_idx: HashMap<String, usize> = HashMap::new();
    for (i, c) in changes.iter().enumerate() {
        if let Some(id) = change_id(c) {
            last_idx.insert(id, i);
        }
    }
    changes
        .into_iter()
        .enumerate()
        .filter(|(i, c)| change_id(c).map(|id| last_idx[&id] == *i).unwrap_or(false))
        .map(|(_, c)| c)
        .collect()
}

fn change_id(c: &Change) -> Option<String> {
    if c.change_type.as_deref().is_some_and(|t| t != "file") {
        return None; // mudanças de drive compartilhado não interessam
    }
    c.file_id.clone().or_else(|| c.file.as_ref().map(|f| f.id.clone()))
}

pub(crate) fn remove_subtree(map: &mut HashMap<String, CatalogItem>, id: &str) -> usize {
    if !map.contains_key(id) {
        return 0;
    }
    let mut children: HashMap<&str, Vec<&str>> = HashMap::new();
    for it in map.values() {
        if let Some(p) = it.parent_drive_id.as_deref() {
            children.entry(p).or_default().push(&it.drive_id);
        }
    }
    let mut doomed: Vec<String> = Vec::new();
    let mut seen: HashSet<&str> = HashSet::new();
    let mut stack = vec![id];
    while let Some(x) = stack.pop() {
        if !seen.insert(x) {
            continue;
        }
        doomed.push(x.to_string());
        if let Some(ch) = children.get(x) {
            stack.extend(ch.iter().copied());
        }
    }
    for d in &doomed {
        map.remove(d);
    }
    doomed.len()
}

/// Aplica as mudanças e devolve as pastas que precisam ter a subárvore varrida.
pub(crate) fn apply_changes(
    map: &mut HashMap<String, CatalogItem>,
    root_drive_id: &str,
    changes: Vec<Change>,
) -> Result<Vec<String>, SyncError> {
    let changes = dedupe_last(changes);
    let mut present: Vec<DriveFile> = Vec::new();

    // 1) Remoções (exclusão, perda de acesso, lixeira).
    for c in changes {
        let Some(id) = change_id(&c) else { continue };
        let gone = c.removed || c.file.as_ref().is_some_and(|f| f.trashed);
        if gone {
            if id == root_drive_id {
                return Err(SyncError::RootUnavailable(
                    "a pasta foi excluída, enviada para a lixeira ou deixou de estar acessível".into(),
                ));
            }
            remove_subtree(map, &id);
        } else if let Some(f) = c.file {
            present.push(f);
        }
    }

    // 2) Entradas/atualizações, repetindo enquanto houver progresso (o pai de um item
    //    pode entrar no catálogo por outra mudança do mesmo lote).
    let mut to_scan = Vec::new();
    loop {
        let mut progressed = false;
        present.retain(|f| {
            if f.id == root_drive_id {
                if let Some(r) = map.get_mut(&f.id) {
                    let parent = r.parent_drive_id.clone();
                    *r = to_item(f, parent.as_deref());
                }
                progressed = true;
                return false;
            }
            let parent_in_tree = f
                .parents
                .first()
                .filter(|p| map.get(p.as_str()).is_some_and(|it| it.kind == "folder"))
                .cloned();
            match parent_in_tree {
                Some(p) => {
                    let was_present = map.contains_key(&f.id);
                    map.insert(f.id.clone(), to_item(f, Some(&p)));
                    if f.is_folder() && !was_present {
                        to_scan.push(f.id.clone());
                    }
                    progressed = true;
                    false
                }
                None => true,
            }
        });
        if !progressed || present.is_empty() {
            break;
        }
    }

    // 3) O que sobrou tem pai fora da biblioteca: se estava no catálogo, saiu.
    for f in present {
        remove_subtree(map, &f.id);
    }
    Ok(to_scan)
}
