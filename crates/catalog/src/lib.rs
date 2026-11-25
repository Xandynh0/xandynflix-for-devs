//! Classificação determinística da biblioteca: curso, módulo, aula e materiais.
//!
//! Lógica pura — sem rede, sem banco, sem Tauri. Entrada: itens do espelho do Drive +
//! correções manuais. Saída: árvore lógica com papéis, ordem, títulos limpos, faixas de
//! confiança e motivos com códigos estáveis. Os dados originais nunca são alterados.

mod classify;
pub mod model;
pub mod normalize;
pub mod parse;

pub use classify::classify;
pub use model::*;
