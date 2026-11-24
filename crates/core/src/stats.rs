//! Contadores do proxy — base para validar que só baixamos o necessário.

use serde::Serialize;
use std::sync::atomic::{AtomicU64, Ordering::Relaxed};

#[derive(Default)]
pub struct Stats {
    pub client_requests: AtomicU64,
    pub upstream_requests: AtomicU64,
    pub upstream_bytes: AtomicU64,
    pub served_bytes: AtomicU64,
    pub cache_hit_bytes: AtomicU64,
    pub cache_written_bytes: AtomicU64,
    pub client_cancels: AtomicU64,
    pub upstream_resumes: AtomicU64,
    pub errors: AtomicU64,
}

#[derive(Debug, Serialize, Clone, Copy, Default)]
pub struct StatsSnapshot {
    pub client_requests: u64,
    pub upstream_requests: u64,
    pub upstream_bytes: u64,
    pub served_bytes: u64,
    pub cache_hit_bytes: u64,
    pub cache_written_bytes: u64,
    pub client_cancels: u64,
    pub upstream_resumes: u64,
    pub errors: u64,
}

impl Stats {
    pub fn add(c: &AtomicU64, n: u64) {
        c.fetch_add(n, Relaxed);
    }
    pub fn snapshot(&self) -> StatsSnapshot {
        StatsSnapshot {
            client_requests: self.client_requests.load(Relaxed),
            upstream_requests: self.upstream_requests.load(Relaxed),
            upstream_bytes: self.upstream_bytes.load(Relaxed),
            served_bytes: self.served_bytes.load(Relaxed),
            cache_hit_bytes: self.cache_hit_bytes.load(Relaxed),
            cache_written_bytes: self.cache_written_bytes.load(Relaxed),
            client_cancels: self.client_cancels.load(Relaxed),
            upstream_resumes: self.upstream_resumes.load(Relaxed),
            errors: self.errors.load(Relaxed),
        }
    }
    pub fn reset(&self) {
        for c in [
            &self.client_requests,
            &self.upstream_requests,
            &self.upstream_bytes,
            &self.served_bytes,
            &self.cache_hit_bytes,
            &self.cache_written_bytes,
            &self.client_cancels,
            &self.upstream_resumes,
            &self.errors,
        ] {
            c.store(0, Relaxed);
        }
    }
}
