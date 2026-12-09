import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extrairEventosAssociado,
  filtrarAuditoria,
  gerarAuditoriaCSV,
} from './auditoriaExport';
import { Auditoria } from './types';

test('gerarAuditoriaCSV gera arquivo com BOM UTF-8, separador ponto-e-vírgula e datas dd/mm/aaaa hh:mm', () => {
  const eventos: Auditoria[] = [
    {
      id: 'aud_1',
      quem: 'Tesouraria UBE-MS',
      uid: 'uid_1',
      quando: '2026-05-15T18:30:00.000Z', // 14:30 em America/Campo_Grande (-04:00)
      acao: 'BAIXA_PAGAMENTO',
      colecao: 'parcelas',
      docId: 'parc_UBE-0001_2026',
      refs: 'mat:UBE-0001 | an:UBE-0001_2026 | lanc:lanc_99',
      resumo: 'Pagamento registrado; recibo 2026-0001.',
    },
  ];

  const csv = gerarAuditoriaCSV(eventos);
  assert.ok(csv.startsWith('\uFEFF'), 'CSV deve iniciar com BOM UTF-8');

  const semBom = csv.slice(1);
  const linhas = semBom.split('\r\n');
  assert.equal(linhas.length, 2);
  assert.equal(
    linhas[0],
    'Data/Hora;Usuário;Ação;Coleção;Documento;Referências;Resumo'
  );

  // Data no formato brasileiro dd/mm/aaaa hh:mm
  assert.match(linhas[1], /^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2};/);
  assert.ok(linhas[1].includes('15/05/2026 14:30;'));
  assert.ok(linhas[1].includes(';BAIXA_PAGAMENTO;'));
  assert.ok(linhas[1].includes('"Pagamento registrado; recibo 2026-0001."'));
});

test('filtrarAuditoria e extrairEventosAssociado filtram corretamente por período, ação e matrícula', () => {
  const eventos: Auditoria[] = [
    {
      id: 'aud_1',
      quem: 'Cássio Pereira',
      uid: 'u1',
      quando: '2026-03-10T15:00:00.000Z',
      acao: 'BAIXA_PAGAMENTO',
      colecao: 'parcelas',
      docId: 'UBE-0001_2026',
      refs: 'mat:UBE-0001 | lanc:l1',
      resumo: 'Baixa UBE-0001',
    },
    {
      id: 'aud_2',
      quem: 'Maria Diretoria',
      uid: 'u2',
      quando: '2026-04-20T15:00:00.000Z',
      acao: 'ESTORNO_PAGAMENTO',
      colecao: 'parcelas',
      docId: 'parc_10',
      refs: 'mat:UBE-0010 | lanc:est_1',
      resumo: 'Estorno UBE-0010',
    },
  ];

  const filtradosAcao = filtrarAuditoria(eventos, { acao: 'ESTORNO' });
  assert.equal(filtradosAcao.length, 1);
  assert.equal(filtradosAcao[0].id, 'aud_2');

  const filtradosPeriodo = filtrarAuditoria(eventos, {
    dataInicio: '2026-03-01',
    dataFim: '2026-03-31',
  });
  assert.equal(filtradosPeriodo.length, 1);
  assert.equal(filtradosPeriodo[0].id, 'aud_1');

  const mat1 = extrairEventosAssociado(eventos, 'UBE-0001');
  assert.equal(mat1.length, 1);
  assert.equal(mat1[0].id, 'aud_1');
});
