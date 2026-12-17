import React, { useState } from 'react';
import { useLocation } from 'react-router-dom';
import { SignIn, SignUp } from '@clerk/react';
import ShaderBackground from '../ShaderBackground';
import InspirationCard from '../InspirationCard';
import InfoModal from '../InfoModal';
import AppIcon from '../AppIcon';
import LoginBackdrop from './LoginBackdrop';

const CLERK_APPEARANCE = {
  variables: {
    colorBackground: '#252522',
    colorInputBackground: '#1e1e1c',
    colorText: '#d8cbbc',
    colorTextSecondary: '#a89d8e',
    colorPrimary: '#d8cbbc',
    colorTextOnPrimaryBackground: '#1e1e1c',
    colorInputText: '#d8cbbc',
    borderRadius: '0px',
  },
  elements: {
    card: 'border border-[#3d3a34] shadow-none',
    formButtonPrimary: 'bg-[#d8cbbc] text-[#1e1e1c] hover:bg-[#e2d7ca] border border-[#d8cbbc]',
  },
};

const AuthContainer: React.FC = () => {
  const location = useLocation();
  const [showTerms, setShowTerms] = useState(false);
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
            <AppIcon className="h-9 sm:h-11 w-9 sm:w-11 rounded-full shrink-0" />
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
                  appearance={CLERK_APPEARANCE}
                />
              ) : (
                <SignIn
                  routing="hash"
                  signUpUrl="/signup"
                  fallbackRedirectUrl="/dashboard"
                  appearance={CLERK_APPEARANCE}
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
