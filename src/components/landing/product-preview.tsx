"use client"

import { useState } from 'react'
import Image from 'next/image'
import { useLanguage } from '@/context/language-context'
import {
  LayoutDashboard,
  ShoppingCart,
  Package,
  Boxes,
  Users,
  FileText,
  LineChart,
  CheckCircle2,
} from 'lucide-react'

type TabType = 'dashboard' | 'pos' | 'products' | 'stock' | 'udhaar' | 'invoices' | 'reports'

interface TabConfig {
  id: TabType
  labelKey: string
  icon: React.ElementType
  titleKey: string
  descKey: string
  benefits: [string, string, string]
  imageSrc: string
}

export function LandingProductPreview() {
  const { t } = useLanguage()
  const [activeTab, setActiveTab] = useState<TabType>('dashboard')
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({})

  const tabs: TabConfig[] = [
    { id: 'dashboard', labelKey: 'productPreview.tab1', icon: LayoutDashboard, titleKey: 'productPreview.dashTitle', descKey: 'productPreview.dashDesc', benefits: ['productPreview.dashB1', 'productPreview.dashB2', 'productPreview.dashB3'], imageSrc: '/screenshots/hero-dashboard.webp' },
    { id: 'pos', labelKey: 'productPreview.tab2', icon: ShoppingCart, titleKey: 'productPreview.posTitle', descKey: 'productPreview.posDesc', benefits: ['productPreview.posB1', 'productPreview.posB2', 'productPreview.posB3'], imageSrc: '/screenshots/pos.webp' },
    { id: 'products', labelKey: 'productPreview.tab3', icon: Package, titleKey: 'productPreview.productsTitle', descKey: 'productPreview.productsDesc', benefits: ['productPreview.productsB1', 'productPreview.productsB2', 'productPreview.productsB3'], imageSrc: '/screenshots/products.webp' },
    { id: 'stock', labelKey: 'productPreview.tab4', icon: Boxes, titleKey: 'productPreview.stockTitle', descKey: 'productPreview.stockDesc', benefits: ['productPreview.stockB1', 'productPreview.stockB2', 'productPreview.stockB3'], imageSrc: '/screenshots/stock.webp' },
    { id: 'udhaar', labelKey: 'productPreview.tab5', icon: Users, titleKey: 'productPreview.udhaarTitle', descKey: 'productPreview.udhaarDesc', benefits: ['productPreview.udhaarB1', 'productPreview.udhaarB2', 'productPreview.udhaarB3'], imageSrc: '/screenshots/udhaar.webp' },
    { id: 'invoices', labelKey: 'productPreview.tab6', icon: FileText, titleKey: 'productPreview.invoicesTitle', descKey: 'productPreview.invoicesDesc', benefits: ['productPreview.invoicesB1', 'productPreview.invoicesB2', 'productPreview.invoicesB3'], imageSrc: '/screenshots/invoices.webp' },
    { id: 'reports', labelKey: 'productPreview.tab7', icon: LineChart, titleKey: 'productPreview.reportsTitle', descKey: 'productPreview.reportsDesc', benefits: ['productPreview.reportsB1', 'productPreview.reportsB2', 'productPreview.reportsB3'], imageSrc: '/screenshots/reports.webp' },
  ]

  const currentTab = tabs.find((tItem) => tItem.id === activeTab) || tabs[0]

  const handleImageError = (id: string) => {
    setFailedImages((prev) => ({ ...prev, [id]: true }))
  }

  return (
    <section id="product" className="py-10 sm:py-16 lg:py-20 bg-slate-900 text-slate-100 border-b border-slate-800">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6 sm:space-y-8">
        
        {/* Section Headline */}
        <div className="max-w-3xl text-left space-y-2">
          <span className="text-[11px] sm:text-xs font-bold text-indigo-300 bg-indigo-950/80 px-2.5 sm:px-3 py-1 rounded-md border border-indigo-800">
            {t('productPreview.badge')}
          </span>
          <h2 className="text-[1.5rem] sm:text-3xl lg:text-4xl xl:text-5xl font-extrabold text-white tracking-tight leading-[1.2]">
            {t('productPreview.headline')}
          </h2>
        </div>

        {/* Tab Buttons - horizontal scroll on mobile */}
        <div
          role="tablist"
          aria-label="Product feature preview tabs"
          className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto pb-2 border-b border-slate-800 scrollbar-none -mx-4 px-4 sm:mx-0 sm:px-0"
        >
          {tabs.map((tab) => {
            const Icon = tab.icon
            const isActive = activeTab === tab.id
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                aria-controls={`tab-panel-${tab.id}`}
                onClick={() => setActiveTab(tab.id)}
                className={`flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2.5 sm:py-3 rounded-xl text-xs sm:text-sm font-bold whitespace-nowrap transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 min-h-[44px] ${
                  isActive
                    ? 'bg-indigo-600 text-white ring-2 ring-indigo-400 shadow-lg shadow-indigo-600/30'
                    : 'bg-slate-950 text-slate-300 hover:text-white hover:bg-slate-800 border border-slate-800'
                }`}
              >
                <Icon className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0" />
                <span>{t(tab.labelKey)}</span>
              </button>
            )
          })}
        </div>

        {/* Tab Panel Content Container */}
        <div
          id={`tab-panel-${currentTab.id}`}
          role="tabpanel"
          className="rounded-2xl border border-slate-800 bg-slate-950 p-3 sm:p-6 lg:p-8 shadow-2xl space-y-5 sm:space-y-8"
        >
          {/* Main Screenshot Container */}
          <div className="rounded-xl overflow-hidden border border-slate-800 bg-slate-900 ring-1 ring-slate-800/80">
            {/* Window bar */}
            <div className="flex items-center justify-between px-3 sm:px-4 py-2.5 sm:py-3 bg-slate-900 border-b border-slate-800 text-xs text-slate-400 font-mono">
              <div className="flex items-center gap-2">
                <div className="h-2.5 w-2.5 sm:h-3 sm:w-3 rounded-full bg-red-500/80" />
                <div className="h-2.5 w-2.5 sm:h-3 sm:w-3 rounded-full bg-amber-500/80" />
                <div className="h-2.5 w-2.5 sm:h-3 sm:w-3 rounded-full bg-emerald-500/80" />
                <span className="ml-2 hidden sm:inline text-slate-400">
                  inventorylite.app/app/{currentTab.id}
                </span>
              </div>
              <span className="text-indigo-400 font-sans font-semibold text-[10px] sm:text-xs">
                Live Software View
              </span>
            </div>

            {/* Real Screenshot or Fallback */}
            {!failedImages[currentTab.id] ? (
              <Image
                src={currentTab.imageSrc}
                alt={`Inventory Lite ${t(currentTab.labelKey)} interface screenshot`}
                width={1280}
                height={800}
                loading="lazy"
                unoptimized
                className="w-full h-auto object-cover object-top max-h-[200px] sm:max-h-[400px] lg:max-h-[520px]"
                onError={() => handleImageError(currentTab.id)}
              />
            ) : (
              <div className="p-6 sm:p-8 text-center space-y-3 sm:space-y-4 bg-slate-950">
                <currentTab.icon className="h-12 w-12 sm:h-16 sm:w-16 text-indigo-400 mx-auto" />
                <h3 className="text-lg sm:text-xl font-bold text-white">{t(currentTab.titleKey)}</h3>
                <p className="text-slate-400 text-xs sm:text-sm max-w-lg mx-auto">{t(currentTab.descKey)}</p>
              </div>
            )}
          </div>

          {/* Title, Description & 3 Benefits */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6 items-start pt-1 sm:pt-2">
            <div className="lg:col-span-6 space-y-2 sm:space-y-3 text-left">
              <h3 className="text-xl sm:text-2xl lg:text-3xl font-extrabold text-white leading-snug">
                {t(currentTab.titleKey)}
              </h3>
              <p className="text-sm sm:text-base text-slate-300 leading-[1.7]">
                {t(currentTab.descKey)}
              </p>
            </div>

            <div className="lg:col-span-6 space-y-2.5 sm:space-y-3 bg-slate-900 p-4 sm:p-5 rounded-xl border border-slate-800">
              <h4 className="text-[10px] sm:text-xs font-bold uppercase tracking-wider text-indigo-400 mb-1 sm:mb-2">
                {t('productPreview.keyBenefits')}
              </h4>
              <ul className="space-y-2 sm:space-y-2.5">
                {currentTab.benefits.map((bKey, idx) => (
                  <li key={idx} className="flex items-start gap-2.5 sm:gap-3 text-xs sm:text-sm lg:text-base text-slate-200">
                    <CheckCircle2 className="h-4 w-4 sm:h-5 sm:w-5 text-emerald-400 shrink-0 mt-0.5" />
                    <span className="leading-snug">{t(bKey)}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

        </div>
      </div>
    </section>
  )
}
