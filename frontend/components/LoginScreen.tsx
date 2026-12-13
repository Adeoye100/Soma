import React, { useState, useEffect, useCallback } from 'react';
import { authService, LoginCredentials, SignupCredentials } from '../services/authService';
import { Sparkles } from 'lucide-react';
import AppIcon from './AppIcon';
import { GoogleIcon } from '@/components/brand-icons';
import { useNavigate, Link, useLocation } from 'react-router-dom';
import InspirationCard from './InspirationCard';
import SupportCard from './SupportCard';
import ForgotPasswordForm from './ForgotPasswordForm';
import { Avatar, AvatarImage, AvatarFallback } from './Avatar';
import PasswordStrengthIndicator, { PasswordValidationState } from './PasswordStrengthIndicator';
import ShaderBackground from './ShaderBackground';
import LoginBackdrop from './forms/LoginBackdrop';
import InfoModal from './InfoModal';
import { getUserAvatarUrl } from '../utils/avatar';
import { humanizeError } from '../utils/errorMessages';

const LoginScreen: React.FC = () => {
  const location = useLocation();
  const [isLogin, setIsLogin] = useState(true);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showTerms, setShowTerms] = useState(false);
  const [showForgotPassword, setShowForgotPassword] = useState(false);
  const [username, setUsername] = useState('');
  const [gender, setGender] = useState('male');
  const [error, setError] = useState<string | null>(null);
  const [rememberMe, setRememberMe] = useState(true);
  const [signupSuccess, setSignupSuccess] = useState(false);
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);

  const [passwordFocused, setPasswordFocused] = useState(false);
  const [passwordValidation, setPasswordValidation] = useState<PasswordValidationState>({
    length: false,
    uppercase: false,
    lowercase: false,
    number: false,
    specialChar: false,
  });
  const isPasswordValid = Object.values(passwordValidation).every(Boolean);

  const validatePassword = (pass: string) => {
    setPasswordValidation({
      length: pass.length >= 8,
      uppercase: /[A-Z]/.test(pass),
      lowercase: /[a-z]/.test(pass),
      number: /[0-9]/.test(pass),
      specialChar: /[^A-Za-z0-9]/.test(pass),
    });
  };

  const validateEmail = (email: string): boolean => {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    return emailRegex.test(email) && email.length <= 254;
  };

  const validateForm = (): { isValid: boolean; errors: string[] } => {
    const errors: string[] = [];

    if (!email.trim()) {
      errors.push('Email is required');
    } else if (!validateEmail(email)) {
      errors.push('Please enter a valid email address');
    }

    if (!password) {
      errors.push('Password is required');
    } else if (!isLogin && password.length < 8) {
      errors.push('Password must be at least 8 characters');
    }

    if (!isLogin) {
      if (!username.trim()) {
        errors.push('Username is required');
      } else if (username.trim().length < 2) {
        errors.push('Username must be at least 2 characters');
      }

      if (!gender) {
        errors.push('Gender selection is required');
      }
    }

    return { isValid: errors.length === 0, errors };
  };

  useEffect(() => {
    if (location.state?.showSignup) {
      setIsLogin(false);
    }
  }, [location.state]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    const validation = validateForm();
    if (!validation.isValid) {
      setError(validation.errors[0]);
      setLoading(false);
      return;
    }

    submitCredentials();
  };

  const submitCredentials = async () => {
    const handleAuthError = (error: any) => {
      if (error?.code === 'RATE_LIMITED') {
        setError('You are trying a little too fast. Wait a moment and try again.');
      } else if (isLogin && error?.code === 'INVALID_CREDENTIALS') {
        setError('That email or password does not match our records. Please try again.');
      } else if (!isLogin && error?.code === 'USER_ALREADY_EXISTS') {
        setError('An account with that email already exists. Try signing in instead.');
      } else if (error?.code === 'EMAIL_NOT_CONFIRMED') {
        setError('Please open the confirmation link in your email before signing in.');
      } else if (error?.code === 'WEAK_PASSWORD') {
        setError('Use a password with at least 8 characters.');
      } else if (error?.code === 'INVALID_EMAIL') {
        setError('Please enter a valid email address.');
      } else {
        setError(humanizeError(error, isLogin ? 'auth_signin' : 'auth_signup'));
      }
    };

    try {
      let response;
      if (isLogin) {
        const loginCredentials: LoginCredentials = {
          email: email.trim().toLowerCase(),
          password
        };
        response = await authService.login(loginCredentials);
      } else {
        const signupCredentials: SignupCredentials = {
          email: email.trim().toLowerCase(),
          password,
          username: username.trim(),
          fullName: username.trim(),
          gender: gender as 'male' | 'female' | 'other'
        };
        response = await authService.signup(signupCredentials);
      }

      if (!response.success) {
        throw response.error;
      }

      if (isLogin) {
        navigate('/app');
      } else {
        if (response.data?.requiresConfirmation) {
          setSignupSuccess(true);
        } else if (response.data?.session) {
          navigate('/app');
        }
      }
    } catch (err: any) {
      handleAuthError(err);
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setLoading(true);
    setError(null);
    try {
      setError('Google sign-in is currently not available. Please use email and password to sign in.');
    } catch (err: any) {
      setError(humanizeError(err, 'auth_signin'));
    } finally {
      setLoading(false);
    }
  };

  const avatarUrl = !isLogin
    ? getUserAvatarUrl(username || 'default')
    : '';


  return (

    <div className="relative isolate min-h-screen flex items-center justify-center bg-[#000000] px-4 sm:px-6 transition-colors duration-300">
      <LoginBackdrop />
      <div className="relative z-10 max-w-4xl w-full grid grid-cols-1 md:grid-cols-2 gap-6 md:gap-8 items-center">
        <div className="hidden md:flex flex-col p-6 md:p-8">
          <div className="flex items-center gap-3 mb-4">
            <AppIcon className="h-9 sm:h-11 w-9 sm:w-11 rounded-full shrink-0" />
            <h1
              className="font-['Preospe'] text-3xl sm:text-4xl font-bold text-white"
              style={{ fontFamily: "'Preospe', sans-serif" }}
            >
              Somma
            </h1>
          </div>
          <p className="text-white/80 text-base sm:text-lg mb-6 transition-colors duration-300 text-pretty">
            Your focused AI study partner. Generate practice exams from your course notes and master every topic.
          </p>
          <div className="hidden lg:block"><InspirationCard /></div>
        </div>
        <div className="w-full">
          <ShaderBackground className="p-4 sm:p-6 md:p-8">
            {showTerms && <InfoModal onClose={() => setShowTerms(false)} />}
            {showForgotPassword ? (
              <ForgotPasswordForm onBackToLogin={() => setShowForgotPassword(false)} />
            ) : (
              signupSuccess ? (
                <div className="text-center">
                  <h2 className="text-xl sm:text-2xl font-bold text-slate-800 dark:text-slate-100 mb-2 transition-colors duration-300">Check your inbox!</h2>
                  <p className="text-slate-500 dark:text-slate-400 transition-colors duration-300">
                    We've sent a confirmation link to <strong>{email}</strong>. Please click the link to complete your registration.
                  </p>
                </div>
              ) :

              <>
                {!isLogin && (
                  <div className="flex justify-center mb-4">
                    <Avatar>
                      <AvatarImage src={avatarUrl} alt="Avatar" />
                      <AvatarFallback>{username.slice(0, 2).toUpperCase()}</AvatarFallback>
                    </Avatar>
                  </div>
                )}
                <h2 className="text-xl sm:text-2xl font-bold text-center text-slate-800 dark:text-slate-100 mb-2 transition-colors duration-300">{isLogin ? 'Welcome Back!' : 'Create Your Account'}</h2>
                <p className="text-center text-sm sm:text-base text-slate-500 dark:text-slate-400 mb-6 transition-colors duration-300">{isLogin ? 'Log in to continue your learning journey.' : 'Sign up to get started.'}</p>

                {error && (
                    <div className="bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-300 px-4 py-2 rounded-lg text-sm text-center mb-4 transition-colors duration-300" role="alert">
                    {error}
                    </div>
                )}

                <form onSubmit={handleSubmit} className="space-y-4 sm:space-y-6">
                    {!isLogin && (
                        <>
                            <div>
                            <label htmlFor="username" className="block text-xs sm:text-sm font-medium text-slate-600 dark:text-slate-400 transition-colors duration-300">Username</label>
                            <input
                                id="username"
                                name="username"
                                type="text"
                                autoComplete="username"
                                required
                                value={username}
                                onChange={e => setUsername(e.target.value)}
                                className="mt-1 block h-9 sm:h-10 w-full rounded-md border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-700 py-2 px-3 text-sm focus:border-primary-500 focus:outline-none focus:ring-primary-500 transition-colors duration-300"
                                placeholder="Enter your username"
                            />
                            </div>
                        <div>
                            <label htmlFor="gender" className="block text-xs sm:text-sm font-medium text-slate-600 dark:text-slate-400 transition-colors duration-300">Gender</label>
                            <select
                                id="gender"
                                name="gender"
                                required
                                value={gender}
                                onChange={e => setGender(e.target.value)}
                                className="mt-1 block h-9 sm:h-10 w-full rounded-md border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-700 py-2 px-3 text-sm focus:border-primary-500 focus:outline-none focus:ring-primary-500 transition-colors duration-300"
                            >
                                <option value="male">Male</option>
                                <option value="female">Female</option>
                            </select>
                        </div>
                        </>
                     )}
                    <div>
                    <label htmlFor="email" className="block text-xs sm:text-sm font-medium text-slate-600 dark:text-slate-400 transition-colors duration-300">Email address</label>
                    <input
                        id="email"
                        name="email"
                        type="email"
                        autoComplete="email"
                        required
                        value={email}
                        onChange={e => setEmail(e.target.value)}
                        className="mt-1 block h-9 sm:h-10 w-full rounded-md border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-700 py-2 px-3 text-sm focus:border-primary-500 focus:outline-none focus:ring-primary-500 transition-colors duration-300"
                    />
                    </div>
                    <div>
                    <label htmlFor="password" className="block text-xs sm:text-sm font-medium text-slate-600 dark:text-slate-400 transition-colors duration-300">Password</label>
                    <input
                        id="password"
                        name="password"
                        type="password"
                        autoComplete="current-password"
                        minLength={!isLogin ? 8 : undefined}
                        required
                        value={password}
                        onFocus={() => setPasswordFocused(true)}
                        onBlur={() => setPasswordFocused(false)}
                        onChange={e => {
                          setPassword(e.target.value);
                          if (!isLogin) {
                            validatePassword(e.target.value);
                          }
                        }}
                        className="mt-1 block h-9 sm:h-10 w-full rounded-md border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-700 py-2 px-3 text-sm focus:border-primary-500 focus:outline-none focus:ring-primary-500 transition-colors duration-300"
                    />
                    </div>
                    {!isLogin && passwordFocused && <PasswordStrengthIndicator validation={passwordValidation} />}
                    {isLogin && (
                      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                        <div className="flex items-center">
                          <input
                            id="remember-me"
                            name="remember-me"
                            type="checkbox"
                            checked={rememberMe}
                            onChange={(e) => setRememberMe(e.target.checked)}
                            className="h-4 w-4 rounded border-slate-300 text-primary-600 focus:ring-primary-500 dark:border-slate-600 dark:bg-slate-700 dark:focus:ring-offset-slate-800 transition-colors duration-300"
                          />
                          <label htmlFor="remember-me" className="ml-2 block text-xs sm:text-sm text-slate-700 dark:text-slate-300 transition-colors duration-300">
                            Remember me pal!
                          </label>
                        </div>
                        <div className="text-xs sm:text-sm">
                          <button type="button" onClick={() => setShowForgotPassword(true)} className="font-semibold text-primary-600 hover:text-primary-500 transition-colors duration-300">Forgot password?</button>
                        </div>
                      </div>
                    )}


                    <div>
                      <button type="submit" disabled={loading} className="w-full flex items-center justify-center gap-2 h-9 sm:h-10 rounded-md bg-primary px-4 text-sm sm:text-base font-semibold text-primary-foreground shadow-xs hover:bg-primary/90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-50 disabled:cursor-not-allowed transition-colors duration-200">
                        {loading ? 'Processing...' : (
                          <><Sparkles className="h-4 w-4 sm:h-5 sm:w-5" />
                          <span>{isLogin ? 'Log In' : 'Sign Up'}</span></>
                        )}
                      </button>
                    </div>
                </form>

                <div className="relative my-6">
                  <div className="absolute inset-0 flex items-center" aria-hidden="true">
                    <div className="w-full border-t border-border transition-colors duration-200" />
                  </div>
                  <div className="relative flex justify-center text-xs sm:text-sm">
                    <span className="bg-card px-2 text-muted-foreground transition-colors duration-200">Or continue with</span>
                  </div>
                </div>

                <div>
                  <button onClick={handleGoogleSignIn} disabled={loading} className="w-full inline-flex justify-center items-center gap-2 sm:gap-3 h-9 sm:h-10 px-4 border border-input rounded-md shadow-xs bg-background text-xs sm:text-sm font-medium text-foreground hover:bg-muted focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-ring disabled:opacity-50 transition-colors duration-200">
                    <GoogleIcon className="h-4 w-4 sm:h-5 sm:w-5" />
                    <span>Sign in with Google</span>
                  </button>
                </div>
                <p className="mt-6 text-center text-xs sm:text-sm text-slate-500 dark:text-slate-400 transition-colors duration-300">
                    {isLogin ? "Don't have an account?" : "Already have an account?"}
                    <button onClick={() => setIsLogin(!isLogin)} className="font-semibold text-primary-600 hover:text-primary-500 ml-1 transition-colors duration-300">
                    {isLogin ? 'Sign up' : 'Log in'}
                    </button>
                </p>
                <div className="mt-4 text-center text-xs text-slate-500 dark:text-slate-400 transition-colors duration-300">
                  By signing up, you agree to our
                  <button onClick={() => setShowTerms(true)} className="font-semibold text-primary-600 hover:text-primary-500 ml-1 transition-colors duration-300">
                    Terms & Support
                  </button>
                </div>
                </>
              )}
          </ShaderBackground>
        </div>
      </div>
    </div>

  );
};

export default LoginScreen;
