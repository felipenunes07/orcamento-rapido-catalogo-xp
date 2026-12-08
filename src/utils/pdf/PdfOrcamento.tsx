import { unitPrice } from '../../services/customerPricing'

import React from 'react'
import { Document, Page, Text, View } from '@react-pdf/renderer'
import { QuoteData } from '../../types'
import { formatCurrency } from '../formatters'
import { styles } from './styles'

// Componente para renderizar o documento PDF do orçamento
const PdfOrcamento = ({ quote }: { quote: QuoteData }) => {
  const currentDate = new Date(quote.date).toLocaleDateString('pt-BR')
  
  return (
    <Document>
      <Page size="A4" style={styles.body}>
        <Text style={styles.header}>Orçamento #{quote.number} - Catálogo Orçamento Fácil</Text>
        <Text style={styles.date}>Data: {currentDate}</Text>
        <View style={styles.tableContainer}>
          <View style={styles.tableRow}>
            <Text style={styles.tableHeader}>Produto</Text>
            <Text style={styles.tableHeader}>Cor</Text>
            <Text style={styles.tableHeader}>Qualidade</Text>
            <Text style={styles.tableHeader}>Valor Unitário</Text>
            <Text style={styles.tableHeader}>Quantidade</Text>
            <Text style={styles.tableHeader}>Subtotal</Text>
          </View>
          {quote.items.map((item, idx) => (
            <View style={styles.tableRow} key={idx}>
              <Text style={styles.tableCell}>{item.product.modelo}</Text>
              <Text style={styles.tableCell}>{item.product.cor}</Text>
              <Text style={styles.tableCell}>{item.product.qualidade}</Text>
              <Text style={styles.tableCell}>
                {formatCurrency(
                  unitPrice(item.product)
                )}
              </Text>
              <Text style={styles.tableCell}>{item.quantity}</Text>
              <Text style={styles.tableCell}>
                {formatCurrency(
                  unitPrice(item.product) * item.quantity
                )}
              </Text>
            </View>
          ))}
        </View>
        {quote.coupon && <View>
          <Text>Subtotal: {formatCurrency(quote.coupon.subtotalCents / 100)}</Text>
          <Text>Cupom {quote.coupon.code}: - {formatCurrency(quote.coupon.discountCents / 100)}</Text>
          <Text>Referência do orçamento: {quote.id}</Text>
        </View>}
        <Text style={styles.total}>Total: {formatCurrency(quote.total)}</Text>
        <Text style={styles.footer}>Obrigado pela preferência!</Text>
      </Page>
    </Document>
  )
}

export default PdfOrcamento
