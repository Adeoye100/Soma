import React, { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronDown } from 'lucide-react';
import { useAnimeEntrance } from './useAnimeEntrance';

const ease = [0.22, 1, 0.36, 1] as const;

const FAQS = [
  {
    q: 'Is Somma free to use?',
    a: 'Yes. You can start free with no credit card required and generate daily practice exams from your uploaded study notes.',
  },
  {
    q: 'What file types can I upload?',
    a: 'Lecture slides, PDFs, scanned pages, Word documents, PNG, JPEG, WEBP note photos, plain text, and Markdown up to 50 MB.',
  },
  {
    q: 'Are answers fact-checked?',
    a: 'Yes. Somma cross-checks key claims against external reference sources during exam creation and links verified references under each answer after you submit.',
  },
  {
    q: 'How does Somma grade written answers?',
    a: 'Somma evaluates your written answer against the model answer from your notes, awards partial credit, and shows exactly what you missed.',
  },
  {
    q: 'Who can see my uploaded notes and how does proctoring work?',
    a: 'Your notes, sessions, and mastery history stay private to your account. Optional exam proctoring runs 100% locally inside your browser with zero webcam uploads, and you can turn it on or off anytime.',
  },
  {
    q: 'What happens if I refresh or the timer ends?',
    a: 'Your answers and remaining time are saved automatically across refreshes and mobile app switches. When the timer ends, Somma submits and grades your completed answers right away.',
  },
];

export const FaqSection: React.FC = () => {
  const [openIndex, setOpenIndex] = useState<number | null>(0);

  const sectionRef = useAnimeEntrance<HTMLDivElement>('[data-anime]', {
    translateY: 16,
    duration: 360,
    stagger: 40,
  });

  const toggle = (i: number) => setOpenIndex((prev) => (prev === i ? null : i));

  return (
    <section id="faq" className="scroll-mt-20 py-24 sm:py-32 border-t border-border bg-base">
      <div ref={sectionRef} className="max-w-2xl mx-auto px-4 sm:px-6">
        <div data-anime className="mb-12">
          <h2 className="text-3xl sm:text-4xl font-heading font-bold text-text-1">
            Common questions before you start.
          </h2>
        </div>

        <div className="space-y-3" role="list">
          {FAQS.map((item, i) => (
            <div
              key={item.q}
              data-anime
              role="listitem"
              className="rounded-none border border-border bg-surface-1 overflow-hidden"
            >
              <button
                type="button"
                id={`faq-trigger-${i}`}
                aria-expanded={openIndex === i}
                aria-controls={`faq-panel-${i}`}
                onClick={() => toggle(i)}
                className="w-full flex items-center justify-between gap-4 px-5 py-4 text-left text-sm font-semibold text-text-1 hover:bg-surface-2/60 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
              >
                <span className="leading-snug">{item.q}</span>
                <ChevronDown
                  className={`size-4 shrink-0 text-text-2 transition-transform duration-200 ${openIndex === i ? 'rotate-180' : ''}`}
                  aria-hidden="true"
                />
              </button>

              <AnimatePresence initial={false}>
                {openIndex === i && (
                  <motion.div
                    id={`faq-panel-${i}`}
                    role="region"
                    aria-labelledby={`faq-trigger-${i}`}
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.22, ease }}
                  >
                    <p className="px-5 pb-5 pt-0 text-sm text-text-2 leading-relaxed border-t border-border">
                      <span className="block pt-4">{item.a}</span>
                    </p>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
};

export default FaqSection;
