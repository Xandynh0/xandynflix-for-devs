//! Relatório da varredura: formatos, compatibilidade com o player e candidatos ao bench.

use crate::out_dir;
use anyhow::Result;
use estudos_core::drive::DriveClient;
use estudos_core::probe::{self, Category, Playback, VideoProbe};
use estudos_core::scan::ScannedItem;
use futures_util::stream::{self, StreamExt};
use std::collections::BTreeMap;
use std::fmt::Write as _;
use std::time::Duration;

pub async fn probe_all(d: &DriveClient, items: &[ScannedItem], parallel: usize) -> Vec<(usize, VideoProbe)> {
    let videos: Vec<usize> = items
        .iter()
        .enumerate()
        .filter(|(_, i)| probe::categorize(&i.file) == Category::Video && i.file.can_download())
        .map(|(n, _)| n)
        .collect();
    let total = videos.len();
    let mut done = 0usize;
    let mut out = Vec::with_capacity(total);
    let mut s = stream::iter(videos)
        .map(|n| async move { (n, probe::probe_video(d, &items[n].file).await) })
        .buffer_unordered(parallel.max(1));
    while let Some(r) = s.next().await {
        done += 1;
        eprint!("\r  inspecionando vídeos... {done}/{total}   ");
        out.push(r);
    }
    if total > 0 {
        eprintln!();
    }
    out.sort_by_key(|(n, _)| *n);
    out
}

fn gb(b: u64) -> String {
    if b >= 1 << 30 {
        format!("{:.2} GB", b as f64 / (1u64 << 30) as f64)
    } else {
        format!("{:.1} MB", b as f64 / (1u64 << 20) as f64)
    }
}

fn label(p: Playback) -> &'static str {
    match p {
        Playback::Native => "Nativo (toca direto, com seek)",
        Playback::NativeIfHevc => "HEVC (depende de GPU/extensão)",
        Playback::Remux => "Remux (troca contêiner, sem recodificar)",
        Playback::TranscodeAudio => "Converter só o áudio",
        Playback::Transcode => "Recodificar vídeo",
        Playback::Unknown => "Indeterminado",
    }
}

pub fn write(items: &[ScannedItem], probes: &[(usize, VideoProbe)], elapsed: Duration) -> Result<()> {
    let mut r = String::new();
    let files: Vec<&ScannedItem> = items.iter().filter(|i| !i.file.is_folder()).collect();
    let folders = items.len() - files.len();
    let total: u64 = files.iter().filter_map(|i| i.file.size).sum();
    writeln!(r, "# Relatório da varredura — Etapa 0\n")?;
    writeln!(r, "- Itens: {} ({} pastas, {} arquivos) — {}", items.len(), folders, files.len(), gb(total))?;
    writeln!(r, "- Tempo de varredura+inspeção: {:.1}s", elapsed.as_secs_f64())?;
    let max_depth = items.iter().map(|i| i.depth).max().unwrap_or(0);
    writeln!(r, "- Profundidade máxima: {max_depth}\n")?;

    // Por categoria
    let mut cats: BTreeMap<Category, (usize, u64)> = BTreeMap::new();
    for i in &files {
        let e = cats.entry(probe::categorize(&i.file)).or_default();
        e.0 += 1;
        e.1 += i.file.size.unwrap_or(0);
    }
    writeln!(r, "## Arquivos por categoria\n\n| Categoria | Qtd | Tamanho |\n|---|---:|---:|")?;
    for (c, (n, b)) in &cats {
        writeln!(r, "| {c:?} | {n} | {} |", gb(*b))?;
    }

    // Extensões de vídeo
    let mut exts: BTreeMap<String, (usize, u64)> = BTreeMap::new();
    for i in files.iter().filter(|i| probe::categorize(&i.file) == Category::Video) {
        let e = exts.entry(probe::ext_of(&i.file)).or_default();
        e.0 += 1;
        e.1 += i.file.size.unwrap_or(0);
    }
    writeln!(r, "\n## Vídeos por extensão\n\n| Extensão | Qtd | Tamanho |\n|---|---:|---:|")?;
    for (e, (n, b)) in &exts {
        writeln!(r, "| .{e} | {n} | {} |", gb(*b))?;
    }

    // Compatibilidade com o player integrado
    if !probes.is_empty() {
        let mut pb: BTreeMap<Playback, (usize, u64)> = BTreeMap::new();
        let mut codecs: BTreeMap<String, usize> = BTreeMap::new();
        let mut moov_end = 0usize;
        for (n, p) in probes {
            let e = pb.entry(p.playback).or_default();
            e.0 += 1;
            e.1 += items[*n].file.size.unwrap_or(0);
            let k = format!(
                "{} / {} / {}",
                p.container,
                p.video_codec.as_deref().unwrap_or("?"),
                if p.audio_codecs.is_empty() { "-".into() } else { p.audio_codecs.join("+") }
            );
            *codecs.entry(k).or_default() += 1;
            if p.moov_at_end == Some(true) {
                moov_end += 1;
            }
        }
        let vbytes: u64 = probes.iter().map(|(n, _)| items[*n].file.size.unwrap_or(0)).sum::<u64>().max(1);
        writeln!(r, "\n## Compatibilidade com o player integrado (WebView2)\n\n| Situação | Qtd | Tamanho | % bytes |\n|---|---:|---:|---:|")?;
        for (p, (n, b)) in &pb {
            writeln!(r, "| {} | {n} | {} | {:.1}% |", label(*p), gb(*b), *b as f64 * 100.0 / vbytes as f64)?;
        }
        writeln!(r, "\n## Contêiner / codec de vídeo / áudio\n\n| Combinação | Qtd |\n|---|---:|")?;
        for (k, n) in &codecs {
            writeln!(r, "| {k} | {n} |")?;
        }
        writeln!(r, "\n- MP4 com índice (moov) no fim do arquivo: **{moov_end}**")?;
        let unknown: Vec<_> = probes.iter().filter(|(_, p)| p.playback == Playback::Unknown).collect();
        for (n, p) in unknown.iter().take(10) {
            writeln!(r, "  - indeterminado: `{}` — {}", items[*n].path, p.note.as_deref().unwrap_or(""))?;
        }
    }

    // Riscos
    writeln!(r, "\n## Pontos de atenção\n")?;
    let blocked: Vec<_> = files.iter().filter(|i| !i.file.can_download()).collect();
    writeln!(r, "- Arquivos com download bloqueado (`canDownload=false`): **{}**", blocked.len())?;
    for i in blocked.iter().take(10) {
        writeln!(r, "  - `{}`", i.path)?;
    }
    let no_dur = files
        .iter()
        .filter(|i| probe::categorize(&i.file) == Category::Video)
        .filter(|i| i.file.video_media_metadata.as_ref().and_then(|v| v.duration_millis).is_none())
        .count();
    writeln!(r, "- Vídeos sem duração nos metadados do Drive: **{no_dur}** (duração virá do player/probe)")?;
    let archives: Vec<_> = files.iter().filter(|i| probe::categorize(&i.file) == Category::Archive).collect();
    writeln!(r, "- Arquivos compactados (não navegáveis sem extrair): **{}** ({})", archives.len(), gb(archives.iter().filter_map(|i| i.file.size).sum()))?;
    for i in archives.iter().take(10) {
        writeln!(r, "  - `{}` ({})", i.path, gb(i.file.size.unwrap_or(0)))?;
    }
    let shortcuts = items.iter().filter(|i| i.via_shortcut).count();
    writeln!(r, "- Itens alcançados via atalho: **{shortcuts}**")?;

    // Profundidade dos vídeos (insumo para a heurística de cursos/módulos)
    let mut depth: BTreeMap<u32, usize> = BTreeMap::new();
    for i in files.iter().filter(|i| probe::categorize(&i.file) == Category::Video) {
        *depth.entry(i.depth).or_default() += 1;
    }
    writeln!(r, "\n## Profundidade dos vídeos (0 = pasta selecionada)\n")?;
    for (d, n) in &depth {
        writeln!(r, "- nível {d}: {n}")?;
    }

    // Candidatos ao bench
    writeln!(r, "\n## Candidatos para `stage0 bench --file <ID>`\n")?;
    let pick = |f: &dyn Fn(&VideoProbe) -> bool| {
        probes
            .iter()
            .filter(|(_, p)| f(p))
            .max_by_key(|(n, _)| items[*n].file.size.unwrap_or(0))
            .map(|(n, _)| &items[*n])
    };
    let cands: [(&str, Option<&ScannedItem>); 4] = [
        ("maior MP4 nativo", pick(&|p| p.playback == Playback::Native && p.container != "mkv")),
        ("MP4 com moov no fim", pick(&|p| p.moov_at_end == Some(true))),
        ("precisa remux/conversão", pick(&|p| matches!(p.playback, Playback::Remux | Playback::TranscodeAudio | Playback::Transcode))),
        ("HEVC", pick(&|p| p.playback == Playback::NativeIfHevc)),
    ];
    for (what, it) in cands {
        match it {
            Some(i) => writeln!(r, "- {what}: `{}` — {} — `{}`", i.file.id, gb(i.file.size.unwrap_or(0)), i.path)?,
            None => writeln!(r, "- {what}: (nenhum)")?,
        }
    }

    // Amostra da árvore (2 níveis) para calibrar a classificação
    writeln!(r, "\n## Amostra da estrutura (até nível 2)\n\n```")?;
    for i in items.iter().filter(|i| i.file.is_folder() && i.depth <= 2).take(80) {
        writeln!(r, "{}{}", "  ".repeat(i.depth as usize), i.file.name)?;
    }
    writeln!(r, "```")?;

    let dir = out_dir();
    std::fs::write(dir.join("scan-report.md"), &r)?;
    let json = serde_json::json!({
        "items": items,
        "probes": probes.iter().map(|(n, p)| serde_json::json!({"id": items[*n].file.id, "path": items[*n].path, "probe": p})).collect::<Vec<_>>(),
    });
    std::fs::write(dir.join("scan.json"), serde_json::to_vec_pretty(&json)?)?;
    println!("{r}");
    println!("Relatório salvo em {}", dir.join("scan-report.md").display());
    Ok(())
}
