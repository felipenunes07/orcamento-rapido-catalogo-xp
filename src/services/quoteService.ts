
import { CartItem, QuoteCoupon, QuoteData } from '../types';
import { supabase } from "@/integrations/supabase/client";
import * as XLSX from 'xlsx';
import { quoteTotal, unitPrice } from './customerPricing';

// Local storage key to store quotes
const QUOTES_STORAGE_KEY = 'quotes_database';
const BUCKET_NAME = 'excel_orcamentos';

// Uma resposta perdida em /use pode ter sido confirmada no CRM. Repetir sempre com o mesmo orçamento.
export function pendingCampaignQuote(accountId: string, catalog: string, items: CartItem[], coupon: QuoteCoupon) {
  const key = `xp-cupom-pendente:${accountId}:${catalog}`
  const cart = JSON.stringify(items.map(({ product, quantity }) => [product.sku, quantity, unitPrice(product), product.promocao ?? null]))
  const signature = JSON.stringify([cart, coupon.code, coupon.quoteProof, coupon.subtotalCents, coupon.discountCents])
  return {
    restore(): QuoteData | null {
      try {
        const record = JSON.parse(sessionStorage.getItem(key) || 'null')
        if (record?.signature !== signature || !Number.isSafeInteger(record.number) || record.number < 1 ||
          typeof record.id !== 'string' || !/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(record.id)) return null
        const excelFilename = `orcamento-${record.number}-${record.id}.xlsx`
        return { id: record.id, number: record.number, date: record.date, coupon, items, total: coupon.totalCents / 100,
          excelFilename, excelLink: record.hasExcel ? supabase.storage.from(BUCKET_NAME).getPublicUrl(excelFilename).data.publicUrl : undefined }
      } catch { return null }
    },
    remember(quote: QuoteData) {
      try { sessionStorage.setItem(key, JSON.stringify({ signature, id: quote.id, number: quote.number, date: quote.date, hasExcel: Boolean(quote.excelLink) })) } catch { /* Armazenamento indisponível. A tela ainda mantém a tentativa. */ }
    },
    clear() {
      try { sessionStorage.removeItem(key) } catch { /* Sem armazenamento. */ }
    },
  }
}

// Get the next available quote number
export const getNextQuoteNumber = async (): Promise<number> => {
  try {
    // Try to get the highest quote number from Supabase
    const { data, error } = await supabase
      .from('orcamentos')
      .select('numero')
      .order('numero', { ascending: false })
      .limit(1);
    
    if (error) {
      console.error('Error fetching quotes from Supabase:', error);
      // Fall back to local storage if there's an error
      return getNextLocalQuoteNumber();
    }
    
    // If we have data from Supabase, return the highest number + 1
    if (data && data.length > 0) {
      return data[0].numero + 1;
    }
    
    // If no quotes in Supabase, start from 1
    return 1;
  } catch (error) {
    console.error('Failed to get next quote number', error);
    // Fall back to local storage if there's an exception
    return getNextLocalQuoteNumber();
  }
};

// Fallback to get the next quote number from local storage
const getNextLocalQuoteNumber = (): number => {
  const quotes = getStoredQuotes();
  // If there are no quotes, start from 1, otherwise get the highest number + 1
  return quotes.length > 0 
    ? Math.max(...quotes.map(quote => quote.number)) + 1 
    : 1;
};

// Get all stored quotes from local storage
export const getStoredQuotes = (): QuoteData[] => {
  try {
    const storedQuotes = localStorage.getItem(QUOTES_STORAGE_KEY);
    return storedQuotes ? JSON.parse(storedQuotes) : [];
  } catch (error) {
    console.error('Failed to get stored quotes', error);
    return [];
  }
};

export function quoteWorkbook(quote: QuoteData) {
  const wsData = [
      ['Orçamento #', quote.number.toString()],
      ['Data', new Date(quote.date).toLocaleDateString('pt-BR')],
      [''],
      ['SKU', 'Produto', 'Cor', 'Qualidade', 'Valor Unitário', 'Quantidade', 'Subtotal'],
      ...quote.items.map((item) => {
        const price = unitPrice(item.product)
        return [
          item.product.sku,
          item.product.modelo,
          item.product.cor,
          item.product.qualidade,
          price,
          item.quantity,
          price * item.quantity,
        ]
      }),
      [''],
      ...(quote.coupon ? [
        ['Subtotal', '', '', '', '', '', quote.coupon.subtotalCents / 100],
        ['Cupom ' + quote.coupon.code, '', '', '', '', '', -quote.coupon.discountCents / 100],
        ['Referência do orçamento', quote.id],
      ] : []),
      ['Total:', '', '', '', '', '', quote.total],
    ];
    
  const ws = XLSX.utils.aoa_to_sheet(wsData);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Orçamento');
  return wb;
}

// Create Excel file and upload to Supabase Storage
async function createAndUploadExcel(quote: QuoteData): Promise<string | null> {
  try {
    // Convert to binary
    const excelBuffer = XLSX.write(quoteWorkbook(quote), { bookType: 'xlsx', type: 'array' });
    const excelBlob = new Blob([excelBuffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    
    // Upload to Supabase Storage
    const filePath = quote.excelFilename;
    
    const { data, error } = await supabase.storage
      .from(BUCKET_NAME)
      .upload(filePath, excelBlob, {
        contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        upsert: true
      });
    
    if (error) {
      console.error('Error uploading Excel file to Supabase:', error);
      return null;
    }
    
    // Get public URL
    const { data: publicUrlData } = supabase.storage
      .from(BUCKET_NAME)
      .getPublicUrl(filePath);
      
    return publicUrlData.publicUrl;
  } catch (error) {
    console.error('Error creating/uploading Excel file:', error);
    return null;
  }
}

// Save a new quote to Supabase and local storage
export const saveQuote = async (items: CartItem[], coupon?: QuoteCoupon): Promise<QuoteData> => {
  try {
    // Get the next quote number
    const quoteNumber = await getNextQuoteNumber();
    
    // Calculate total
    const total = coupon ? coupon.totalCents / 100 : quoteTotal(items);

    // Create the quote object
    const id = crypto.randomUUID();
    const excelFilename = coupon ? `orcamento-${quoteNumber}-${id}.xlsx` : `orcamento-${quoteNumber}.xlsx`;
    
    const newQuote: QuoteData = {
      id,
      number: quoteNumber,
      items,
      total,
      date: new Date().toISOString(),
      excelFilename,
      ...(coupon ? { coupon } : {}),
    };

    // Upload Excel file and get public URL
    const excelLink = await createAndUploadExcel(newQuote);
    
    // Save quote to Supabase
    const { data: supabaseData, error: supabaseError } = await supabase
      .from('orcamentos')
      .insert({
        id,
        numero: quoteNumber,
        items: items.map(({ product, quantity }, index) => ({
          product: { ...product }, quantity, ...(coupon && index === 0 ? { couponCode: coupon.code, couponProof: coupon.quoteProof } : {}),
        })),
        total: total,
        excel_filename: excelFilename,
        excel_link: excelLink
      })
      .select()
      .single();
    
    if (supabaseError) {
      if (coupon) throw new Error('Não foi possível salvar o orçamento com cupom. Tente novamente.')
      console.error('Error saving quote to Supabase:', supabaseError);
      // Fall back to local storage if Supabase fails
      return saveToLocalStorage(newQuote);
    }
    
    // Update the quote ID with the one from Supabase
    if (supabaseData) {
      newQuote.id = supabaseData.id;
      newQuote.excelLink = excelLink;
      
      // Still save to localStorage as a backup
      saveToLocalStorage(newQuote);
    } else if (coupon) throw new Error('Não foi possível confirmar o orçamento com cupom.')
    
    return newQuote;
  } catch (error) {
    if (coupon) throw error;
    console.error('Failed to save quote:', error);
    // Fall back to local storage if there's an exception
    const quoteNumber = getNextLocalQuoteNumber();
    const localQuote: QuoteData = {
      id: crypto.randomUUID(),
      number: quoteNumber,
      items,
      total: quoteTotal(items),
      date: new Date().toISOString(),
      excelFilename: `orcamento-${quoteNumber}.xlsx`
    };
    return saveToLocalStorage(localQuote);
  }
};

// Helper function to save to local storage
function saveToLocalStorage(quote: QuoteData): QuoteData {
  try {
    const quotes = getStoredQuotes();
    quotes.push(quote);
    localStorage.setItem(QUOTES_STORAGE_KEY, JSON.stringify(quotes));
    return quote;
  } catch (error) {
    console.error('Failed to save quote to local storage:', error);
    return quote;
  }
}

// Generate a shareable link for a quote with its excel file
export const getShareableQuoteLink = (quote: QuoteData): string => {
  if (quote.excelLink) {
    return quote.excelLink;
  }
  
  // Fallback if no excel link is available
  return `https://orcamentos.example.com/excel/${quote.id}`;
};
