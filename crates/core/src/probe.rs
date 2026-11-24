//! Classificação de arquivos e inspeção de vídeos via leituras parciais (Range),
//! sem baixar o arquivo: lê só cabeçalho, o índice `moov` (MP4) ou o início (MKV).

use crate::drive::{DriveClient, DriveFile};
use anyhow::{bail, Result};
use serde::Serialize;

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq, Hash, PartialOrd, Ord)]
#[serde(rename_all = "snake_case")]
pub enum Category {
    Folder,
    Video,
    Audio,
    Pdf,
    Image,
    Subtitle,
    Html,
    GoogleNative,
    OfficeDoc,
    TextOrCode,
    Archive,
    Other,
}

pub fn ext_of(f: &DriveFile) -> String {
    f.file_extension
        .clone()
        .or_else(|| f.name.rsplit_once('.').map(|(_, e)| e.to_string()))
        .unwrap_or_default()
        .to_ascii_lowercase()
}

pub fn categorize(f: &DriveFile) -> Category {
    let ext = ext_of(f);
    let m = f.mime_type.as_str();
    if f.is_folder() {
        return Category::Folder;
    }
    if m.starts_with("application/vnd.google-apps.") {
        return Category::GoogleNative;
    }
    // .ts é ambíguo: MPEG-TS (vídeo) ou TypeScript — decide pelo MIME.
    if ext == "ts" {
        return if m.starts_with("video/") { Category::Video } else { Category::TextOrCode };
    }
    match ext.as_str() {
        "mp4" | "m4v" | "mov" | "mkv" | "webm" | "avi" | "wmv" | "flv" | "mts" | "m2ts" | "mpg"
        | "mpeg" | "3gp" | "ogv" | "vob" => return Category::Video,
        "srt" | "vtt" | "ass" | "ssa" | "sub" => return Category::Subtitle,
        "pdf" => return Category::Pdf,
        "html" | "htm" => return Category::Html,
        "zip" | "rar" | "7z" | "tar" | "gz" => return Category::Archive,
        "doc" | "docx" | "xls" | "xlsx" | "ppt" | "pptx" | "odt" | "ods" | "odp" | "rtf" => {
            return Category::OfficeDoc
        }
        "mp3" | "m4a" | "aac" | "wav" | "ogg" | "opus" | "flac" => return Category::Audio,
        "txt" | "md" | "json" | "xml" | "csv" | "yml" | "yaml" | "js" | "jsx" | "tsx" | "java" | "py"
        | "c" | "cpp" | "h" | "cs" | "go" | "rs" | "rb" | "php" | "sql" | "css" | "scss" | "kt" | "sh" | "ipynb" => {
            return Category::TextOrCode
        }
        _ => {}
    }
    if m.starts_with("video/") {
        Category::Video
    } else if m.starts_with("audio/") {
        Category::Audio
    } else if m.starts_with("image/") {
        Category::Image
    } else if m.starts_with("text/") {
        Category::TextOrCode
    } else {
        Category::Other
    }
}

/// O que o player integrado (WebView2/Chromium) precisa para tocar o arquivo.
#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq, Hash, PartialOrd, Ord)]
#[serde(rename_all = "snake_case")]
pub enum Playback {
    /// Toca direto via proxy, com seek.
    Native,
    /// HEVC: toca só com decodificação por hardware + extensão HEVC do Windows.
    NativeIfHevc,
    /// Codecs compatíveis, contêiner não (ex.: MKV H.264/AAC): remux sem recodificar.
    Remux,
    /// Vídeo compatível, áudio não (ex.: AC-3): remux + converter só o áudio.
    TranscodeAudio,
    /// Precisa recodificar o vídeo.
    Transcode,
    /// Não foi possível determinar.
    Unknown,
}

#[derive(Debug, Clone, Serialize)]
pub struct VideoProbe {
    pub container: String,
    pub video_codec: Option<String>,
    pub audio_codecs: Vec<String>,
    /// MP4 com índice no fim: exige uma leitura extra do fim do arquivo ao abrir.
    pub moov_at_end: Option<bool>,
    pub moov_bytes: Option<u64>,
    pub fragmented: Option<bool>,
    pub playback: Playback,
    pub note: Option<String>,
}

pub async fn probe_video(drive: &DriveClient, f: &DriveFile) -> VideoProbe {
    let ext = ext_of(f);
    let res = match ext.as_str() {
        "mp4" | "m4v" | "mov" | "3gp" => probe_mp4(drive, f).await,
        "mkv" | "webm" => probe_mkv(drive, f).await,
        other => Ok(VideoProbe {
            container: other.to_string(),
            video_codec: None,
            audio_codecs: vec![],
            moov_at_end: None,
            moov_bytes: None,
            fragmented: None,
            playback: Playback::Transcode,
            note: Some("contêiner não suportado pelo Chromium".into()),
        }),
    };
    res.unwrap_or_else(|e| VideoProbe {
        container: ext,
        video_codec: None,
        audio_codecs: vec![],
        moov_at_end: None,
        moov_bytes: None,
        fragmented: None,
        playback: Playback::Unknown,
        note: Some(format!("{e:#}")),
    })
}

// ---------------- MP4 / ISO-BMFF ----------------

fn be32(b: &[u8]) -> u32 {
    u32::from_be_bytes([b[0], b[1], b[2], b[3]])
}
fn be64(b: &[u8]) -> u64 {
    u64::from_be_bytes(b[..8].try_into().unwrap())
}
fn fourcc(b: &[u8]) -> String {
    String::from_utf8_lossy(&b[..4]).into_owned()
}

/// (tipo, offset do payload, tamanho total) dos boxes contidos em `data`.
fn boxes(data: &[u8]) -> Vec<(String, usize, usize, usize)> {
    let mut out = Vec::new();
    let mut o = 0usize;
    while o + 8 <= data.len() {
        let mut size = be32(&data[o..]) as usize;
        let typ = fourcc(&data[o + 4..]);
        let mut hdr = 8;
        if size == 1 {
            if o + 16 > data.len() {
                break;
            }
            size = be64(&data[o + 8..]) as usize;
            hdr = 16;
        } else if size == 0 {
            size = data.len() - o;
        }
        if size < hdr || o + size > data.len() {
            break;
        }
        out.push((typ, o + hdr, o, size));
        o += size;
    }
    out
}

async fn probe_mp4(drive: &DriveClient, f: &DriveFile) -> Result<VideoProbe> {
    let size = f.size.unwrap_or(0);
    if size < 16 {
        bail!("arquivo vazio");
    }
    // Percorre os boxes de topo lendo só os cabeçalhos (16 bytes cada).
    let mut o = 0u64;
    let mut moov: Option<(u64, u64)> = None;
    let mut mdat_off: Option<u64> = None;
    let mut has_moof = false;
    for _ in 0..64 {
        if o + 8 > size {
            break;
        }
        let h = drive.read_range(&f.id, o, (o + 15).min(size - 1)).await?;
        if h.len() < 8 {
            break;
        }
        let mut bsize = be32(&h) as u64;
        let typ = fourcc(&h[4..]);
        if bsize == 1 && h.len() >= 16 {
            bsize = be64(&h[8..]);
        } else if bsize == 0 {
            bsize = size - o;
        }
        if bsize < 8 {
            bail!("box inválido em {o}");
        }
        match typ.as_str() {
            "moov" => moov = Some((o, bsize)),
            "mdat" if mdat_off.is_none() => mdat_off = Some(o),
            "moof" => has_moof = true,
            _ => {}
        }
        if moov.is_some() && (mdat_off.is_some() || has_moof) {
            break;
        }
        o += bsize;
    }
    let Some((moov_off, moov_size)) = moov else { bail!("índice moov não encontrado") };
    if moov_size > 64 * 1024 * 1024 {
        bail!("moov grande demais ({moov_size} bytes)");
    }
    let data = drive.read_range(&f.id, moov_off, moov_off + moov_size - 1).await?;
    let mut video = None;
    let mut audio = Vec::new();
    let mut fragmented = has_moof;
    for (t, p, s, sz) in boxes(&data) {
        if t != "moov" {
            continue;
        }
        let moov_payload = &data[p..s + sz];
        for (t, p, s, sz) in boxes(moov_payload) {
            if t == "mvex" {
                fragmented = true;
            }
            if t != "trak" {
                continue;
            }
            let (handler, codec) = trak_info(&moov_payload[p..s + sz]);
            match (handler.as_deref(), codec) {
                (Some("vide"), Some(c)) if video.is_none() => video = Some(c),
                (Some("soun"), Some(c)) => audio.push(c),
                _ => {}
            }
        }
    }
    let moov_at_end = mdat_off.map(|m| moov_off > m);
    let playback = verdict_mp4(video.as_deref(), &audio);
    Ok(VideoProbe {
        container: ext_of(f),
        video_codec: video,
        audio_codecs: audio,
        moov_at_end,
        moov_bytes: Some(moov_size),
        fragmented: Some(fragmented),
        playback,
        note: None,
    })
}

fn find<'a>(data: &'a [u8], path: &[&str]) -> Option<&'a [u8]> {
    let (first, rest) = path.split_first()?;
    for (t, p, s, sz) in boxes(data) {
        if t == *first {
            let inner = &data[p..s + sz];
            return if rest.is_empty() { Some(inner) } else { find(inner, rest) };
        }
    }
    None
}

fn trak_info(trak: &[u8]) -> (Option<String>, Option<String>) {
    let handler = find(trak, &["mdia", "hdlr"]).filter(|h| h.len() >= 12).map(|h| fourcc(&h[8..]));
    let codec = find(trak, &["mdia", "minf", "stbl", "stsd"])
        .filter(|s| s.len() >= 16)
        .map(|s| fourcc(&s[12..]));
    (handler, codec)
}

fn verdict_mp4(video: Option<&str>, audio: &[String]) -> Playback {
    let v = match video {
        Some("avc1" | "avc3" | "av01" | "vp09" | "vp08") | None => Playback::Native,
        Some("hvc1" | "hev1") => Playback::NativeIfHevc,
        Some(_) => Playback::Transcode, // mp4v, ProRes, etc.
    };
    let audio_ok = audio.iter().all(|a| matches!(a.trim(), "mp4a" | "Opus" | "opus" | ".mp3" | "mp3" | "fLaC"));
    match (v, audio_ok) {
        (Playback::Native, false) => Playback::TranscodeAudio,
        (v, _) => v,
    }
}

// ---------------- Matroska / WebM ----------------

async fn probe_mkv(drive: &DriveClient, f: &DriveFile) -> Result<VideoProbe> {
    let size = f.size.unwrap_or(0);
    if size == 0 {
        bail!("arquivo vazio");
    }
    // Os CodecIDs ficam no elemento Tracks, quase sempre no início do arquivo.
    let head = drive.read_range(&f.id, 0, (512 * 1024 - 1).min(size - 1)).await?;
    let pos = |needle: &str| head.windows(needle.len()).position(|w| w == needle.as_bytes());
    let has = |needle: &str| pos(needle).is_some();
    let doctype_webm = has("webm");
    let video = [
        ("V_MPEG4/ISO/AVC", "h264"),
        ("V_MPEGH/ISO/HEVC", "hevc"),
        ("V_VP9", "vp9"),
        ("V_VP8", "vp8"),
        ("V_AV1", "av1"),
        ("V_MPEG4/ISO/ASP", "mpeg4-asp"),
        ("V_MPEG2", "mpeg2"),
    ]
    .iter()
    .find(|(id, _)| has(id))
    .map(|(_, n)| n.to_string());
    // Faixas de áudio na ordem em que aparecem (a primeira costuma ser a padrão).
    let mut audio_pos: Vec<(usize, &str)> = [
        ("A_AAC", "aac"),
        ("A_OPUS", "opus"),
        ("A_VORBIS", "vorbis"),
        ("A_EAC3", "eac3"),
        ("A_AC3", "ac3"),
        ("A_DTS", "dts"),
        ("A_MPEG/L3", "mp3"),
        ("A_FLAC", "flac"),
        ("A_TRUEHD", "truehd"),
    ]
    .iter()
    .filter_map(|(id, n)| pos(id).map(|p| (p, *n)))
    .collect();
    audio_pos.sort();
    let audio: Vec<String> = audio_pos.iter().map(|(_, n)| n.to_string()).collect();
    let compatible = |a: &str| matches!(a, "aac" | "opus" | "vorbis" | "mp3" | "flac");
    // Validado no WebView2 158 (Etapa 0): MKV com H.264/VP9/AV1 toca e faz seek
    // nativamente; havendo uma faixa de áudio compatível, o Chromium a escolhe sozinho
    // (mesmo que não seja a primeira). Só E-AC3/AC-3/DTS => imagem SEM som e sem erro.
    let v_ok = matches!(video.as_deref(), Some("h264" | "vp9" | "vp8" | "av1"));
    let any_audio_ok = audio.is_empty() || audio.iter().any(|a| compatible(a));
    let playback = if video.is_none() {
        Playback::Unknown
    } else if video.as_deref() == Some("hevc") {
        Playback::NativeIfHevc
    } else if !v_ok {
        Playback::Transcode
    } else if any_audio_ok {
        Playback::Native
    } else {
        Playback::TranscodeAudio
    };
    Ok(VideoProbe {
        container: if doctype_webm { "webm".into() } else { "mkv".into() },
        video_codec: video,
        audio_codecs: audio,
        moov_at_end: None,
        moov_bytes: None,
        fragmented: None,
        playback,
        note: None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn parses_nested_boxes() {
        // trak > mdia > (hdlr, minf > stbl > stsd)
        fn bx(t: &str, payload: &[u8]) -> Vec<u8> {
            let mut v = ((payload.len() + 8) as u32).to_be_bytes().to_vec();
            v.extend_from_slice(t.as_bytes());
            v.extend_from_slice(payload);
            v
        }
        let mut hdlr = vec![0u8; 8];
        hdlr.extend_from_slice(b"vide");
        hdlr.extend_from_slice(&[0u8; 12]);
        let mut stsd = vec![0, 0, 0, 0, 0, 0, 0, 1];
        stsd.extend_from_slice(&[0, 0, 0, 16]);
        stsd.extend_from_slice(b"avc1");
        stsd.extend_from_slice(&[0u8; 8]);
        let trak = bx(
            "trak",
            &bx("mdia", &[bx("hdlr", &hdlr), bx("minf", &bx("stbl", &bx("stsd", &stsd)))].concat()),
        );
        let (_, _, s, sz) = boxes(&trak)[0].clone();
        let (h, c) = trak_info(&trak[8..s + sz]);
        assert_eq!(h.as_deref(), Some("vide"));
        assert_eq!(c.as_deref(), Some("avc1"));
        assert_eq!(verdict_mp4(Some("avc1"), &["mp4a".into()]), Playback::Native);
        assert_eq!(verdict_mp4(Some("avc1"), &["ac-3".into()]), Playback::TranscodeAudio);
        assert_eq!(verdict_mp4(Some("hvc1"), &[]), Playback::NativeIfHevc);
    }
}
