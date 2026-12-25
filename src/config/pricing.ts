export interface PricingPlan {
  id: 'monthly' | 'sixMonth' | 'yearly'
  nameEn: string
  nameNe: string
  price: number
  priceFormatted: string
  periodEn: string
  periodNe: string
  billingNoteEn: string
  billingNoteNe: string
  effectiveMonthlyEn: string | null
  effectiveMonthlyNe: string | null
  regularPriceEquivalent: number | null
  regularPriceFormatted: string | null
  savings: number | null
  savingsFormatted: string | null
  discountPercent: number | null
  badgeKey: 'bestValue' | null
  isFeatured: boolean
}

export const PRICING_PLANS: PricingPlan[] = [
  {
    id: 'monthly',
    nameEn: 'Monthly Plan',
    nameNe: 'मासिक योजना',
    price: 499,
    priceFormatted: '499',
    periodEn: '/mo',
    periodNe: '/महिना',
    billingNoteEn: '499 × 1 = Rs. 499/-, Total',
    billingNoteNe: '४९९ × १ = Rs. ४९९/-, जम्मा',
    effectiveMonthlyEn: null,
    effectiveMonthlyNe: null,
    regularPriceEquivalent: null,
    regularPriceFormatted: null,
    savings: null,
    savingsFormatted: null,
    discountPercent: null,
    badgeKey: null,
    isFeatured: false,
  },
  {
    id: 'sixMonth',
    nameEn: '6 Month Plan',
    nameNe: '६ महिना योजना',
    price: 399,
    priceFormatted: '399',
    periodEn: '/mo',
    periodNe: '/महिना',
    billingNoteEn: '399 × 6 = Rs. 2,394/-, Total',
    billingNoteNe: '३९९ × ६ = Rs. २,३९४/-, जम्मा',
    effectiveMonthlyEn: 'Billed every 6 months',
    effectiveMonthlyNe: 'हर ६ महिनामा बिल',
    regularPriceEquivalent: 2994,
    regularPriceFormatted: '2,994',
    savings: 600,
    savingsFormatted: '600',
    discountPercent: 20,
    badgeKey: null,
    isFeatured: false,
  },
  {
    id: 'yearly',
    nameEn: '1 Year Plan',
    nameNe: '१ वर्ष योजना',
    price: 350,
    priceFormatted: '350',
    periodEn: '/mo',
    periodNe: '/महिना',
    billingNoteEn: '350 × 12 = Rs. 4,200/-, Total',
    billingNoteNe: '३५० × १२ = Rs. ४,२००/-, जम्मा',
    effectiveMonthlyEn: 'Billed annually',
    effectiveMonthlyNe: 'वार्षिक बिल',
    regularPriceEquivalent: 5988,
    regularPriceFormatted: '5,988',
    savings: 1788,
    savingsFormatted: '1,788',
    discountPercent: 30,
    badgeKey: 'bestValue',
    isFeatured: true,
  },
]
