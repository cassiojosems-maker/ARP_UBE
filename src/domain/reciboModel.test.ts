import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatarDataExtensoBR,
  montarTextoReciboUBE,
  valorPorExtensoBRL,
} from './reciboModel';
import { CONFIG_ENTIDADE_INICIAL } from '../data/defaults';

test('valorPorExtensoBRL formata valores inteiros, centavos e combinações corretamente', () => {
  assert.equal(valorPorExtensoBRL(0), 'zero real');
  assert.equal(valorPorExtensoBRL(100), 'um real');
  assert.equal(valorPorExtensoBRL(1), 'um centavo');
  assert.equal(valorPorExtensoBRL(50), 'cinquenta centavos');
  assert.equal(valorPorExtensoBRL(15000), 'cento e cinquenta reais');
  assert.equal(valorPorExtensoBRL(30000), 'trezentos reais');
  assert.equal(valorPorExtensoBRL(10000), 'cem reais');
  assert.equal(valorPorExtensoBRL(10105), 'cento e um reais e cinco centavos');
  assert.equal(valorPorExtensoBRL(100000), 'um mil reais');
  assert.equal(valorPorExtensoBRL(125075), 'um mil, duzentos e cinquenta reais e setenta e cinco centavos');
  assert.equal(valorPorExtensoBRL(205000), 'dois mil e cinquenta reais');
});

test('formatarDataExtensoBR converte data ISO para português por extenso', () => {
  assert.equal(formatarDataExtensoBR('2026-03-31'), '31 de março de 2026');
  assert.equal(formatarDataExtensoBR('2026-12-09'), '09 de dezembro de 2026');
  assert.equal(formatarDataExtensoBR(''), '—');
});

test('montarTextoReciboUBE inclui valor por extenso, matrícula e referência sem dados sensíveis extras', () => {
  const texto = montarTextoReciboUBE({
    reciboNumero: 'REC-2026-0012',
    nomeCivil: 'João Carlos Nogueira',
    nomeLiterario: 'Carlos Nogueira',
    matricula: 'UBE-0042',
    valorCentavos: 30000,
    dataPagamentoISO: '2026-03-15',
    formaPagamento: 'PIX',
    referencia: 'Anuidade do exercício 2026 (cota única)',
    entidade: CONFIG_ENTIDADE_INICIAL,
    usuarioEmissor: 'Tesouraria UBE-MS',
  });

  assert.ok(texto.includes('João Carlos Nogueira'));
  assert.ok(texto.includes('nome literário Carlos Nogueira'));
  assert.ok(texto.includes('matrícula UBE-0042'));
  assert.ok(texto.includes('R$ 300,00 (trezentos reais)'));
  assert.ok(texto.includes('15/03/2026'));
  assert.ok(texto.includes('por meio de PIX'));
  assert.ok(texto.includes('Anuidade do exercício 2026 (cota única)'));
});

test('montarTextoReciboUBE não duplica nome literário quando igual ao nome civil', () => {
  const texto = montarTextoReciboUBE({
    reciboNumero: 'REC-2026-0013',
    nomeCivil: 'Ana Beatriz Costa',
    nomeLiterario: 'Ana Beatriz Costa',
    matricula: 'UBE-0055',
    valorCentavos: 15000,
    dataPagamentoISO: '2026-04-02',
    formaPagamento: 'Transferência',
    documentoComprovante: 'PIX-9988',
    referencia: 'Anuidade 2026 — 50% (2º ano)',
    entidade: CONFIG_ENTIDADE_INICIAL,
    usuarioEmissor: 'Tesouraria UBE-MS',
  });

  assert.equal(texto.includes('nome literário'), false);
  assert.ok(texto.includes('(matrícula UBE-0055)'));
  assert.ok(texto.includes('comprovante nº PIX-9988'));
  assert.ok(texto.includes('cento e cinquenta reais'));
});
