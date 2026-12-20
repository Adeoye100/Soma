import React, { useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { SignIn, SignUp } from '@clerk/react';
import { dark } from '@clerk/themes';
import ShaderBackground from '../ShaderBackground';
import InspirationCard from '../InspirationCard';
import InfoModal from '../InfoModal';
import AppIcon from '../AppIcon';
import LoginBackdrop from './LoginBackdrop';
import { useTheme } from '../../context/ThemeContext';

function buildClerkAppearance(isDark: boolean) {
  if (isDark) {
    return {
      baseTheme: dark,
      variables: {
        colorBackground: '#252522',
        colorForeground: '#d8cbbc',
        colorMutedForeground: '#b2a797',
        colorNeutral: '#d8cbbc',
        colorPrimary: '#d8cbbc',
        colorPrimaryForeground: '#1e1e1c',
        colorInput: '#1e1e1c',
        colorInputForeground: '#d8cbbc',
        colorBorder: '#3d3a34',
        colorMuted: '#1e1e1c',
        borderRadius: '0px',
      },
      elements: {
        rootBox: 'w-full',
        cardBox: 'w-full shadow-none',
        card: 'w-full bg-transparent border-0 shadow-none p-2 sm:p-4',
        headerTitle: 'text-[#d8cbbc]',
        headerSubtitle: 'text-[#b2a797]',
        socialButtonsBlockButton:
          'border border-[#3d3a34] bg-[#1e1e1c] hover:bg-[#2d2c28] text-[#d8cbbc] shadow-none',
        socialButtonsBlockButtonText: 'text-[#d8cbbc] font-medium',
        dividerLine: 'bg-[#3d3a34]',
        dividerText: 'text-[#b2a797]',
        formFieldLabel: 'text-[#d8cbbc]',
        formFieldInput:
          'border border-[#3d3a34] bg-[#1e1e1c] text-[#d8cbbc] placeholder:text-[#9c9283] shadow-none',
        formButtonPrimary:
          'bg-[#d8cbbc] text-[#1e1e1c] hover:bg-[#e2d7ca] border border-[#d8cbbc] shadow-none',
        footer: 'bg-transparent border-t border-[#3d3a34]',
        footerActionText: 'text-[#b2a797]',
        footerActionLink: 'text-[#d8cbbc] hover:text-[#e2d7ca] font-semibold',
        identityPreviewText: 'text-[#d8cbbc]',
        identityPreviewEditButton: 'text-[#d8cbbc]',
        formResendCodeLink: 'text-[#d8cbbc]',
      },
    };
  }

  return {
    variables: {
      colorBackground: '#e2d7ca',
      colorForeground: '#1e1e1c',
      colorMutedForeground: '#544f47',
      colorNeutral: '#1e1e1c',
      colorPrimary: '#1e1e1c',
      colorPrimaryForeground: '#d8cbbc',
      colorInput: '#ede4d9',
      colorInputForeground: '#1e1e1c',
      colorBorder: '#b4a490',
      colorMuted: '#d8cbbc',
      borderRadius: '0px',
    },
    elements: {
      rootBox: 'w-full',
      cardBox: 'w-full shadow-none',
      card: 'w-full bg-transparent border-0 shadow-none p-2 sm:p-4',
      headerTitle: 'text-[#1e1e1c]',
      headerSubtitle: 'text-[#3f3b35]',
      socialButtonsBlockButton:
        'border border-[#b4a490] bg-[#d8cbbc] hover:bg-[#cdc0b0] text-[#1e1e1c] shadow-none',
      socialButtonsBlockButtonText: 'text-[#1e1e1c] font-medium',
      dividerLine: 'bg-[#b4a490]',
      dividerText: 'text-[#544f47]',
      formFieldLabel: 'text-[#1e1e1c]',
      formFieldInput:
        'border border-[#b4a490] bg-[#ede4d9] text-[#1e1e1c] placeholder:text-[#544f47] shadow-none',
      formButtonPrimary:
        'bg-[#1e1e1c] text-[#d8cbbc] hover:bg-[#35332e] border border-[#1e1e1c] shadow-none',
      footer: 'bg-transparent border-t border-[#b4a490]',
      footerActionText: 'text-[#3f3b35]',
      footerActionLink: 'text-[#1e1e1c] hover:text-[#35332e] font-semibold',
      identityPreviewText: 'text-[#1e1e1c]',
      identityPreviewEditButton: 'text-[#1e1e1c]',
      formResendCodeLink: 'text-[#1e1e1c]',
    },
  };
}

const AuthContainer: React.FC = () => {
  const location = useLocation();
  const { resolved } = useTheme();
  const [showTerms, setShowTerms] = useState(false);
  const clerkAppearance = useMemo(() => buildClerkAppearance(resolved === 'dark'), [resolved]);
  const searchParams = new URLSearchParams(location.search);
  const inviteTopic = searchParams.get('topic')?.trim() || '';
  const hasInvite = Boolean(searchParams.get('invite'));
  const isSignup = Boolean(location.state?.showSignup || location.pathname.includes('/signup') || hasInvite);

  return (
    <div className="relative isolate min-h-screen flex items-center justify-center bg-[#1e1e1c] px-4 sm:px-6 py-8">
      <LoginBackdrop />

      <div className="relative z-10 max-w-4xl w-full grid grid-cols-1 md:grid-cols-2 gap-6 md:gap-8 items-center">
        {/* Left side - Branding and Info */}
        <div className="hidden md:flex flex-col p-6 md:p-8">
          <div className="flex items-center gap-3 mb-4">
            <AppIcon className="h-9 sm:h-11 w-9 sm:w-11 shrink-0" />
            <h1
              className="font-['Preospe'] text-3xl sm:text-4xl font-bold uppercase tracking-wider text-[#d8cbbc]"
              style={{ fontFamily: "'Preospe', sans-serif" }}
            >
              Somma
            </h1>
          </div>
          <p className="text-[#d8cbbc]/85 text-base sm:text-lg mb-6 text-pretty max-w-md">
            Your focused AI study partner. Generate practice exams from your course notes and master every topic.
          </p>
          {hasInvite && (
            <div
              data-testid="exam-invite-banner"
              className="mb-6 border border-[#3d3a34] bg-[#252522] p-3.5 text-xs text-[#d8cbbc]"
            >
              <p className="font-mono uppercase tracking-wider text-[10px] text-[#a89d8e]">
                Proctored Exam Invitation
              </p>
              <p className="mt-1 leading-relaxed">
                You were invited to take a practice exam{inviteTopic ? ` on ${inviteTopic}` : ''}. Sign up to start your attempt.
              </p>
            </div>
          )}
          <div className="hidden lg:block">
            <InspirationCard />
          </div>
        </div>

        {/* Right side - Clerk Auth Alone */}
        <div className="w-full">
          <ShaderBackground className="p-4 sm:p-6 md:p-8">
            {showTerms && <InfoModal onClose={() => setShowTerms(false)} />}
            <div className="flex flex-col items-center w-full">
              {isSignup ? (
                <SignUp
                  routing="hash"
                  signInUrl="/login"
                  fallbackRedirectUrl="/dashboard"
                  appearance={clerkAppearance}
                />
              ) : (
                <SignIn
                  routing="hash"
                  signUpUrl="/signup"
                  fallbackRedirectUrl="/dashboard"
                  appearance={clerkAppearance}
                />
              )}
            </div>
          </ShaderBackground>
        </div>
      </div>
    </div>
  );
};

export default AuthContainer;
