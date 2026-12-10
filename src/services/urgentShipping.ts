const shippingDate = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric',
})

export function urgentShippingMessage(quoteId: string, now = new Date()) {
  return `⚡ *Separação urgente*\nEnvio solicitado para hoje, ${shippingDate.format(now)}.\nReferência da separação: ${quoteId}\n\n`
}
