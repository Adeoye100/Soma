import React, { useState } from 'react';
import { Mail, XCircle } from 'lucide-react';
import { WhatsAppIcon } from '@/components/brand-icons';

interface InfoModalProps {
  onClose: () => void;
}

const FAQContent: React.FC = () => (
  <div className="space-y-5">
    <h3 className="text-xl font-bold text-foreground transition-colors duration-300">Frequently Asked Questions</h3>

    <div>
      <h4 className="font-semibold text-foreground transition-colors duration-300">1. What is Somma?</h4>
      <p className="mt-1 text-muted-foreground transition-colors duration-300">Somma is a study app that turns your notes into timed practice exams, grades your answers with reference links, and tracks weak topics.</p>
    </div>

    <div>
      <h4 className="font-semibold text-foreground transition-colors duration-300">2. Who built Somma?</h4>
      <p className="mt-1 text-muted-foreground transition-colors duration-300">Somma was built by <strong className="font-semibold text-foreground">Adeoye Opeyemi</strong>.</p>
      <div className="flex flex-wrap items-center gap-4 mt-2">
        <a href="mailto:adeoyeopeyemi951@gmail.com" className="flex items-center gap-2 text-sm text-primary hover:underline transition-colors duration-200">
          <Mail className="h-4 w-4" /> adeoyeopeyemi951@gmail.com
        </a>
        <a href="https://wa.me/2348124068599" target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 text-sm text-primary hover:underline transition-colors duration-200">
          <WhatsAppIcon className="h-4 w-4" /> +234 812 406 8599
        </a>
      </div>
    </div>

    <div>
      <h4 className="font-semibold text-slate-800 dark:text-slate-100 transition-colors duration-300">3. Is my data private?</h4>
      <p className="mt-1 text-slate-600 dark:text-slate-300 transition-colors duration-300">Yes. Your files and exam history stay private to your account. We do not sell your data, and you can delete your files or account anytime.</p>
    </div>

    <div>
      <h4 className="font-semibold text-slate-800 dark:text-slate-100 transition-colors duration-300">4. How are exams built and graded?</h4>
      <p className="mt-1 text-slate-600 dark:text-slate-300 transition-colors duration-300">Somma generates objective and written questions from your files, cross-checks key claims against external sources, and links verified references after you submit.</p>
    </div>

    <div>
      <h4 className="font-semibold text-slate-800 dark:text-slate-100 transition-colors duration-300">5. Can I share Somma or send feedback?</h4>
      <p className="mt-1 text-slate-600 dark:text-slate-300 transition-colors duration-300">Yes. Share Somma with classmates, and send feedback or bug reports to <strong className="font-semibold text-slate-800 dark:text-slate-100">Adeoye Opeyemi</strong> via email or WhatsApp above.</p>
    </div>

    <div>
      <h4 className="font-semibold text-slate-800 dark:text-slate-100 transition-colors duration-300">6. Is Somma free?</h4>
      <p className="mt-1 text-slate-600 dark:text-slate-300 transition-colors duration-300">Core study and practice exam features are free during beta.</p>
    </div>
  </div>
);

const TermsContent: React.FC = () => (
  <div className="space-y-5">
    <h3 className="text-xl font-bold text-slate-800 dark:text-slate-100 transition-colors duration-300">Terms and Conditions</h3>
    <p className="text-xs text-slate-500 dark:text-slate-400 transition-colors duration-300">Effective date: October 28, 2025</p>

    <div>
      <h4 className="font-semibold text-slate-800 dark:text-slate-100 transition-colors duration-300">1. Use of Somma</h4>
      <p className="mt-1 text-slate-600 dark:text-slate-300 transition-colors duration-300">By using Somma, you agree to these terms. Somma is built for personal study and exam practice.</p>
    </div>

    <div>
      <h4 className="font-semibold text-slate-800 dark:text-slate-100 transition-colors duration-300">2. User Responsibilities</h4>
      <p className="mt-1 text-slate-600 dark:text-slate-300 transition-colors duration-300">Upload only materials you have permission to study. Do not upload malicious files, abuse the service, or use Somma for academic dishonesty. Violating accounts may be suspended.</p>
    </div>

    <div>
      <h4 className="font-semibold text-slate-800 dark:text-slate-100 transition-colors duration-300">3. Privacy and Data</h4>
      <p className="mt-1 text-slate-600 dark:text-slate-300 transition-colors duration-300">Uploaded notes and exam records are used only to run your study sessions. You own your files and can delete them anytime.</p>
    </div>

    <div>
      <h4 className="font-semibold text-slate-800 dark:text-slate-100 transition-colors duration-300">4. Intellectual Property</h4>
      <p className="mt-1 text-slate-600 dark:text-slate-300 transition-colors duration-300">Somma software, design, and branding belong to <strong className="font-semibold text-slate-800 dark:text-slate-100">Adeoye Emmanuel Opeyemi</strong>. Do not copy, resell, or reverse-engineer the app without written permission.</p>
    </div>

    <div>
      <h4 className="font-semibold text-slate-800 dark:text-slate-100 transition-colors duration-300">5. Liability</h4>
      <p className="mt-1 text-slate-600 dark:text-slate-300 transition-colors duration-300">Somma is provided "as is". We work to keep it accurate and online, but we are not liable for data loss, downtime, or reliance on AI-generated feedback.</p>
    </div>

    <div>
      <h4 className="font-semibold text-slate-800 dark:text-slate-100 transition-colors duration-300">6. Contact and Governing Law</h4>
      <p className="mt-1 text-slate-600 dark:text-slate-300 transition-colors duration-300">Contact <strong className="font-semibold text-slate-800 dark:text-slate-100">Adeoye Opeyemi</strong> at adeoyeopeyemi951@gmail.com or +234 812 406 8599. These terms follow the laws of the <strong className="font-semibold text-slate-800 dark:text-slate-100">Federal Republic of Nigeria</strong>.</p>
    </div>
  </div>
);

const InfoModal: React.FC<InfoModalProps> = ({ onClose }) => {
  const [activeTab, setActiveTab] = useState<'faq' | 'terms'>('faq');

  return (
    <div
      className="fixed inset-0 bg-[#1e1e1c]/70 backdrop-blur-sm flex justify-center items-center z-50 animate-fade-in"
      onClick={onClose}
    >
      <div
        className="bg-card text-card-foreground border border-border rounded-none shadow-2xl w-full max-w-3xl max-h-[90vh] flex flex-col transition-colors duration-300"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex justify-between items-center p-4 border-b border-border sticky top-0 bg-card/90 backdrop-blur-sm transition-colors duration-300">
          <div className="flex border border-border rounded-lg p-1 transition-colors duration-200">
            <button
              onClick={() => setActiveTab('faq')}
              className={`px-4 py-1 text-sm font-semibold rounded-md transition-colors ${
                activeTab === 'faq'
                  ? 'bg-primary text-primary-foreground shadow-xs'
                  : 'text-muted-foreground hover:bg-muted'
              }`}
            >
              FAQ
            </button>
            <button
              onClick={() => setActiveTab('terms')}
              className={`px-4 py-1 text-sm font-semibold rounded-md transition-colors ${
                activeTab === 'terms'
                  ? 'bg-primary text-primary-foreground shadow-xs'
                  : 'text-muted-foreground hover:bg-muted'
              }`}
            >
              Terms & Conditions
            </button>
          </div>
          <button onClick={onClose} aria-label="Close dialog" className="p-2 rounded-full text-muted-foreground hover:bg-muted transition-colors duration-200">
            <XCircle className="h-6 w-6" />
          </button>
        </div>

        <div className="overflow-y-auto p-6 md:p-8 text-slate-600 dark:text-slate-300 text-base leading-relaxed transition-colors duration-300">
          {activeTab === 'faq' ? <FAQContent /> : <TermsContent />}
        </div>
      </div>
    </div>
  );
};

export default InfoModal;
