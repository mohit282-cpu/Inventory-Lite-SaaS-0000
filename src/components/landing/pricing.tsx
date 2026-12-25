"use client"

import { useLanguage } from '@/context/language-context'
import { Button } from '@/components/ui/button'
import { Check } from 'lucide-react'
import { WhatsAppIcon } from '@/components/ui/whatsapp-icon'
import { PRICING_PLANS } from '@/config/pricing'

const WHATSAPP_NUMBER = "9779805330808"

function getWhatsAppUrl(planName: string, lang: string): string {
  let msg: string
  if (lang === 'ne') {
    msg = `नमस्कार, मलाई Inventory Lite को ${planName} योजनामा रुचि छ। कृपया थप जानकारी दिनुहोस्।`
  } else {
    msg = `Hello, I am interested in the Inventory Lite ${planName} plan. Please provide more information.`
  }
  return `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(msg)}`
}

const FEATURES = ['allFeaturesIncluded', 'oneStore', 'regularUpdates', 'prioritySupport'] as const

export function LandingPricing() {
  const { t, language } = useLanguage()
  const isNe = language === 'ne'

  return (
    <section id="pricing" className="py-12 sm:py-16 lg:py-20 bg-white text-slate-900 border-b border-slate-200">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8 sm:space-y-10">
        <div className="max-w-2xl text-left space-y-2">
          <h2 className="text-2xl sm:text-3xl lg:text-4xl font-semibold text-slate-900 tracking-[-0.025em] leading-[1.18]">
            {t('pricing.headline')}
          </h2>
          <p className="text-sm sm:text-base text-slate-600 leading-relaxed text-pretty">
            {t('pricing.description')}
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5 lg:gap-6 items-stretch">
          {PRICING_PLANS.map((plan) => {
            const name = isNe ? plan.nameNe : plan.nameEn
            const period = isNe ? plan.periodNe : plan.periodEn
            const billingNote = isNe ? plan.billingNoteNe : plan.billingNoteEn
            const effectiveMonthly = isNe ? plan.effectiveMonthlyNe : plan.effectiveMonthlyEn
            const savingsText = plan.savingsFormatted ? `${t('pricing.saveNpr')} NPR ${plan.savingsFormatted}` : null

            return (
              <div
                key={plan.id}
                className={`relative flex flex-col rounded-lg border p-6 sm:p-7 transition-colors ${
                  plan.isFeatured
                    ? 'border-indigo-600 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.06)]'
                    : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                {/* Header row */}
                <div className="flex items-center justify-between gap-2 mb-5">
                  <h3 className="text-sm font-semibold text-slate-900 tracking-[-0.01em]">
                    {name}
                  </h3>
                  {plan.badgeKey === 'bestValue' && (
                    <span className="text-[11px] font-medium text-indigo-700 bg-indigo-50 border border-indigo-200/80 px-2 py-0.5 rounded">
                      {t('pricing.bestValue')}
                    </span>
                  )}
                </div>

                {/* Pricing Display */}
                <div className="mb-6 border-b border-slate-100 pb-5">
                  {plan.regularPriceFormatted && (
                    <p className="text-xs text-slate-500 font-mono tabular-nums mb-1">
                      <span className="line-through">NPR {plan.regularPriceFormatted}</span>
                    </p>
                  )}

                  <div className="flex items-baseline gap-1.5">
                    <span className="text-xs font-medium text-slate-600">NPR</span>
                    <span className="text-4xl font-semibold tabular-nums tracking-[-0.03em] text-slate-900 leading-none">
                      {plan.priceFormatted}
                    </span>
                    <span className="text-sm font-normal text-slate-600">
                      {period}
                    </span>
                  </div>

                  <p className="text-xs font-mono tabular-nums text-slate-700 mt-2.5">
                    {billingNote}
                  </p>

                  <div className="flex flex-wrap items-center gap-2 mt-2">
                    {effectiveMonthly && (
                      <span className="text-xs text-slate-600">
                        {effectiveMonthly}
                      </span>
                    )}
                    {savingsText && (
                      <span className="inline-flex items-center text-[11px] font-medium text-emerald-700 bg-emerald-50 border border-emerald-200/70 px-2 py-0.5 rounded">
                        {savingsText}
                      </span>
                    )}
                  </div>
                </div>

                {/* Features List */}
                <ul className="space-y-2.5 mb-6 flex-1">
                  {FEATURES.map((feat) => (
                    <li key={feat} className="flex items-start gap-2.5 text-sm text-slate-700">
                      <Check
                        className={`h-4 w-4 shrink-0 mt-0.5 ${
                          plan.isFeatured ? 'text-indigo-600' : 'text-emerald-700'
                        }`}
                        aria-hidden="true"
                      />
                      <span>{t(`pricing.${feat}`)}</span>
                    </li>
                  ))}
                </ul>

                <p className="text-xs text-slate-600 mb-4 leading-relaxed">
                  {t('pricing.oneStoreNote')}
                </p>

                {/* WhatsApp Contact CTA */}
                <Button
                  asChild
                  size="lg"
                  variant={plan.isFeatured ? 'default' : 'outline'}
                  className="w-full"
                >
                  <a
                    href={getWhatsAppUrl(name, language)}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <WhatsAppIcon className="h-4 w-4 mr-2 shrink-0" />
                    {t('pricing.getMonthlyPlan')}
                  </a>
                </Button>
              </div>
            )
          })}
        </div>
      </div>
    </section>
  )
}
