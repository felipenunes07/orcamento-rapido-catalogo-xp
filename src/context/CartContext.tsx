
import React, { createContext, useContext, useState, useEffect } from 'react';
import { Product, CartItem } from '../types';
import { orderQuantity } from '../services/catalogStock';

interface CartContextType {
  cartItems: CartItem[];
  addToCart: (product: Product, quantity: number) => void;
  updateQuantity: (product: Product, quantity: number) => void;
  removeFromCart: (productId: string) => void;
  clearCart: () => void;
  updateProductPrices: (products: Product[]) => void;
}

const CartContext = createContext<CartContextType | undefined>(undefined);

export const CartProvider: React.FC<{ children: React.ReactNode; storageKey?: string }> = ({ children, storageKey = 'cart' }) => {
  // Load cart from localStorage (inicialização preguiçosa para evitar carrinho vazio no primeiro render)
  const [cartItems, setCartItems] = useState<CartItem[]>(() => {
    const savedCart = localStorage.getItem(storageKey);
    if (savedCart) {
      try {
        return JSON.parse(savedCart);
      } catch (error) {
        console.error('Failed to parse cart from localStorage', error);
      }
    }
    return [];
  });

  // Save cart to localStorage
  useEffect(() => {
    localStorage.setItem(storageKey, JSON.stringify(cartItems));
  }, [cartItems, storageKey]);

  const changeQuantity = (product: Product, requested: number, append: boolean) => {
    setCartItems(items => {
      const existing = items.find(item => item.product.sku === product.sku);
      const quantity = orderQuantity(product, requested + (append ? existing?.quantity ?? 0 : 0));
      if (!quantity) return items.filter(item => item.product.sku !== product.sku);
      const updated = { product, quantity };
      return existing ? items.map(item => item.product.sku === product.sku ? updated : item) : [...items, updated];
    });
  };

  const addToCart = (product: Product, quantity: number) => {
    if (quantity > 0) changeQuantity(product, quantity, true);
  };
  const updateQuantity = (product: Product, quantity: number) => changeQuantity(product, quantity, false);

  const removeFromCart = (productId: string) => {
    setCartItems(prevItems => prevItems.filter(item => item.product.id !== productId));
  };

  const clearCart = () => {
    setCartItems([]);
  };

  const updateProductPrices = (products: Product[]) => {
    setCartItems(prevItems => {
      const newItems = prevItems.map(item => {
        // Encontra o produto atualizado na lista de produtos
        const updatedProduct = products.find(p => p.sku === item.product.sku)
        if (updatedProduct) {
          // Atualiza o produto no carrinho com os novos valores
          return {
            ...item,
            product: updatedProduct
          }
        }
        return item
      })

      // Só atualiza o state se algum preço realmente mudou (evita loop infinito)
      const hasChanges = newItems.some((newItem, index) => {
        const oldItem = prevItems[index]
        return (
          newItem.product.id !== oldItem.product.id ||
          newItem.product.estoque !== oldItem.product.estoque ||
          newItem.product.ativo !== oldItem.product.ativo ||
          newItem.product.valor !== oldItem.product.valor ||
          newItem.product.promocao !== oldItem.product.promocao ||
          newItem.product.qualidade !== oldItem.product.qualidade
        )
      })

      return hasChanges ? newItems : prevItems
    })
  };

  return (
    <CartContext.Provider
      value={{
        cartItems,
        addToCart,
        updateQuantity,
        removeFromCart,
        clearCart,
        updateProductPrices,
      }}
    >
      {children}
    </CartContext.Provider>
  );
};

export const useCart = () => {
  const context = useContext(CartContext);
  if (context === undefined) {
    throw new Error('useCart must be used within a CartProvider');
  }
  return context;
};
