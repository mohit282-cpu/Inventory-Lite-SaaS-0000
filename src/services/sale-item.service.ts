import { BaseService } from './base.service'
import { COLLECTIONS } from '@/config/appwrite'
import { SaleItem } from '@/types'
import { Query } from 'appwrite'

/**
 * Sale Item Service
 * 
 * Handles individual line items within a sale transaction.
 * Stores product name and price snapshots for historical audit integrity.
 */
export class SaleItemService extends BaseService {
  constructor() {
    super(COLLECTIONS.SALE_ITEMS)
  }

  /**
   * Create sale items in batch for a given sale
   */
  async createSaleItems(
    items: Array<{
      saleId: string
      productId: string
      productNameSnapshot: string
      quantity: number
      unitPrice: number
      discount: number
      total: number
    }>,
    businessId: string,
    userId: string
  ): Promise<SaleItem[]> {
    return await Promise.all(
      items.map((item) =>
        this.create<SaleItem>(
          {
            saleId: item.saleId,
            productId: item.productId,
            productNameSnapshot: item.productNameSnapshot,
            quantity: item.quantity,
            unitPrice: item.unitPrice,
            discount: item.discount,
            total: item.total,
          },
          businessId,
          userId
        )
      )
    )
  }

  /**
   * List all sale items for a specific sale
   */
  async getSaleItemsBySaleId(saleId: string, businessId: string): Promise<SaleItem[]> {
    return await this.list<SaleItem>(businessId, [
      Query.equal('saleId', saleId)
    ])
  }

  /**
   * List all sale items for a specific sale (alias)
   */
  async listSaleItems(saleId: string, businessId: string): Promise<SaleItem[]> {
    return await this.getSaleItemsBySaleId(saleId, businessId)
  }

  /**
   * List sale items for a product (history tracking)
   */
  async getSaleItemsByProductId(productId: string, businessId: string): Promise<SaleItem[]> {
    return await this.list<SaleItem>(businessId, [
      Query.equal('productId', productId)
    ])
  }

  /**
   * Fetch sale items for MANY sales in chunked IN-queries instead of one
   * query per sale (fixes the N+1 in report/aggregation call sites).
   * Results are tagged with `_saleId` for grouping.
   */
  async listSaleItemsForSales(
    saleIds: string[],
    businessId: string
  ): Promise<Array<SaleItem & { _saleId: string }>> {
    const CHUNK_SIZE = 50 // bounded query strings; 50 sales can't exceed the 5000 doc cap
    const tagged: Array<SaleItem & { _saleId: string }> = []

    for (let i = 0; i < saleIds.length; i += CHUNK_SIZE) {
      const chunk = saleIds.slice(i, i + CHUNK_SIZE)
      if (chunk.length === 0) continue
      try {
        const items = await this.list<SaleItem>(businessId, [
          Query.equal('saleId', chunk),
          Query.limit(5000),
        ])
        for (const item of items) {
          tagged.push({ ...item, _saleId: item.saleId })
        }
      } catch {
        // Parity with the previous per-sale loop: a failed chunk yields no items
        // for those sales rather than failing the whole report.
      }
    }

    return tagged
  }
}

export const saleItemService = new SaleItemService()
