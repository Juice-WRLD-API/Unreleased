import { ChevronLeft, ScrollText, ShieldCheck } from 'lucide-react'
import { useStorePick } from '../store/useStore'
import { GlassSegmented } from './GlassSegmented'
import { PrivacyContent, TermsContent, type LegalDoc } from './legalContent'

// /terms and /privacy: the same text as LegalModal, at addresses of their own
// so Discord's OAuth settings, app listings and anyone else can link to it.
export default function LegalView({ doc }: { doc: LegalDoc }): JSX.Element {
  const { setActiveView, previousView } = useStorePick('setActiveView', 'previousView')
  const backView = previousView && previousView !== 'terms' && previousView !== 'privacy' ? previousView : 'api-tracker'

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-y-auto">
      <div className="md:hidden sticky top-0 z-10 shrink-0 px-2 pt-2">
        <button
          onClick={() => setActiveView(backView)}
          aria-label="Back"
          className="glass-button w-11 h-11 flex items-center justify-center rounded-full text-text-primary active:opacity-60 transition-opacity"
        >
          <ChevronLeft size={24} strokeWidth={2.25} className="-ml-0.5" />
        </button>
      </div>
      <div className="w-full max-w-2xl mx-auto px-5 md:px-8 pt-4 md:pt-16 pb-16">
        <div className="flex items-center gap-2 mb-4">
          {doc === 'terms' ? <ScrollText size={20} className="text-accent" /> : <ShieldCheck size={20} className="text-accent" />}
          <h1 className="text-text-primary text-2xl md:text-3xl font-black tracking-tight">
            {doc === 'terms' ? 'Terms of Service' : 'Privacy Policy'}
          </h1>
        </div>
        <GlassSegmented<LegalDoc>
          ariaLabel="Document"
          className="mb-6"
          value={doc}
          onChange={(v) => setActiveView(v)}
          options={[
            { value: 'terms', label: 'Terms of Service' },
            { value: 'privacy', label: 'Privacy Policy' },
          ]}
        />
        <article className="relative glass-pane rounded-2xl px-5 md:px-7 py-5 md:py-6 [&_p]:text-sm [&_li]:text-sm [&_h3]:text-base">
          {doc === 'terms' ? <TermsContent /> : <PrivacyContent />}
        </article>
      </div>
    </div>
  )
}
