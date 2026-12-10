import { test } from 'node:test'
import assert from 'node:assert/strict'
import { urgentShippingMessage } from '../src/services/urgentShipping.ts'

test('usa a data em São Paulo e a referência do orçamento mesmo na virada do dia UTC', () => {
  const before = urgentShippingMessage('pedido-1', new Date('2026-12-10T02:59:59Z'))
  assert.match(before, /hoje, 09\/12\/2026\./)
  assert.match(before, /Referência da separação: pedido-1/)
  const after = urgentShippingMessage('pedido-2', new Date('2026-12-10T03:00:00Z'))
  assert.match(after, /hoje, 10\/12\/2026\./)
})
