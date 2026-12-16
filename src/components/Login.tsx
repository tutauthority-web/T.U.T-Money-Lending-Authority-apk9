import React, { useState, useEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Mail,
  Lock,
  Eye,
  EyeOff,
  AlertCircle,
  CheckCircle2,
  ShieldCheck,
  UserRound,
  LogIn,
  UserPlus,
  X,
  Landmark,
  KeyRound,
  BadgeCheck,
  AlertTriangle
} from 'lucide-react';

const localCn = (...classes: Array<string | false | null | undefined>) =>
  classes.filter(Boolean).join(' ');

export const isGmailAddress = (value: string): boolean => {
  const clean = value.trim().toLowerCase();
  return /^[a-z0-9._%+-]+@gmail\.com$/.test(clean);
};

interface PasswordStrength {
  score: 0 | 1 | 2 | 3;
  label: string;
  barColor: string;
  textColor: string;
}

const evaluatePasswordStrength = (value: string): PasswordStrength => {
  if (!value) {
    return { score: 0, label: '', barColor: 'bg-white/10', textColor: 'text-slate-400' };
  }
  const hasMinLength = value.length >= 6;
  const hasStrongLength = value.length >= 10;
  const hasLetter = /[a-zA-Z]/.test(value);
  const hasDigitOrSymbol = /[0-9!@#$%^&*(),.?":{}|<>_\-+=]/.test(value);
  const hasMixedCase = /[a-z]/.test(value) && /[A-Z]/.test(value);

  if (!hasMinLength) {
    return {
      score: 1,
      label: 'Too short (min 6 chars)',
      barColor: 'bg-rose-400',
      textColor: 'text-rose-300'
    };
  }
  if (hasStrongLength && hasMixedCase && hasDigitOrSymbol) {
    return {
      score: 3,
      label: 'Strong password',
      barColor: 'bg-emerald-400',
      textColor: 'text-emerald-300'
    };
  }
  if ((hasLetter && hasDigitOrSymbol) || value.length >= 8) {
    return {
      score: 2,
      label: 'Good password',
      barColor: 'bg-[#EAD39C]',
      textColor: 'text-[#EAD39C]'
    };
  }
  return {
    score: 1,
    label: 'Fair — add numbers or symbols',
    barColor: 'bg-amber-400',
    textColor: 'text-amber-300'
  };
};

interface LoginProps {
  tutLogo: string;
  email: string;
  setEmail: (val: string) => void;
  password: string;
  setPassword: (val: string) => void;
  confirmPassword: string;
  setConfirmPassword: (val: string) => void;
  showPassword: boolean;
  setShowPassword: (val: boolean) => void;
  authMode: 'login' | 'signup';
  setAuthMode: (val: 'login' | 'signup') => void;
  handleEmailAuth: (e: React.FormEvent) => Promise<void>;
  handleLogin: (isRetry?: boolean) => Promise<void>;
  handleForgotPassword: () => Promise<boolean | void>;
  isLoggingIn: boolean;
  setIsLoggingIn: (val: boolean) => void;
  globalError?: string | null;
  setGlobalError: (val: string | null) => void;
  externalAction?: string | null;
}

/**
 * Custom architectural neo-classical bank facade & golden floor-wave SVG artwork.
 * Preserves institutional obsidian-and-gold marble depth without stock clutter.
 */
const SovereignVaultBackdrop: React.FC = () => (
  <div className="pointer-events-none absolute inset-0 overflow-hidden select-none" aria-hidden="true">
    {/* Deep Obsidian Atmospheric Gradient Layer */}
    <div
      className="absolute inset-0"
      style={{
        background:
          'radial-gradient(ellipse 90% 60% at 15% 10%, rgba(24, 48, 102, 0.24) 0%, transparent 58%), radial-gradient(ellipse 75% 55% at 85% 18%, rgba(212, 168, 83, 0.12) 0%, transparent 60%), radial-gradient(ellipse 80% 50% at 50% 100%, rgba(16, 30, 66, 0.35) 0%, transparent 68%)'
      }}
    />

    {/* Masked Architectural Grid Texture */}
    <div
      className="absolute inset-0 vault-grid-pattern opacity-40"
      style={{
        maskImage: 'radial-gradient(ellipse 85% 80% at 55% 45%, black 25%, transparent 100%)',
        WebkitMaskImage: 'radial-gradient(ellipse 85% 80% at 55% 45%, black 25%, transparent 100%)'
      }}
    />

    {/* Soft Directional Horizon Glow Behind Brand & Card */}
    <div
      className="hidden lg:block absolute top-[18%] left-[8%] w-[440px] h-[360px] rounded-full opacity-45 blur-3xl"
      style={{
        background: 'radial-gradient(circle, rgba(223,192,124,0.14) 0%, rgba(30,58,138,0.14) 52%, transparent 76%)'
      }}
    />
    <div
      className="hidden lg:block absolute top-[16%] right-[6%] w-[420px] h-[420px] rounded-full opacity-40 blur-3xl"
      style={{
        background: 'radial-gradient(circle, rgba(214,175,92,0.14) 0%, rgba(30,58,138,0.12) 55%, transparent 78%)'
      }}
    />

    {/* Top-Right Neo-Classical Reserve Facade Illustration */}
    <svg
      viewBox="0 0 800 540"
      className="absolute -top-6 right-[-14%] sm:right-0 w-[620px] sm:w-[780px] h-auto opacity-[0.3] sm:opacity-[0.36]"
      fill="none"
    >
      <defs>
        <linearGradient id="tutPillarGold" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#F6E3AF" stopOpacity="0.88" />
          <stop offset="50%" stopColor="#B88930" stopOpacity="0.46" />
          <stop offset="100%" stopColor="#091124" stopOpacity="0.06" />
        </linearGradient>
        <linearGradient id="tutPedimentGlow" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#1B2A4D" stopOpacity="0.32" />
          <stop offset="55%" stopColor="#DFB459" stopOpacity="0.62" />
          <stop offset="100%" stopColor="#091124" stopOpacity="0.12" />
        </linearGradient>
        <radialGradient id="tutArchLight" cx="65%" cy="52%" r="55%">
          <stop offset="0%" stopColor="#F3D998" stopOpacity="0.35" />
          <stop offset="58%" stopColor="#1E3A7B" stopOpacity="0.16" />
          <stop offset="100%" stopColor="#040814" stopOpacity="0" />
        </radialGradient>
      </defs>

      <ellipse cx="520" cy="295" rx="340" ry="220" fill="url(#tutArchLight)" />

      {/* Classical Pediment Roof */}
      <polygon
        points="240,175 565,78 780,152 780,170 240,190"
        fill="#0D162C"
        stroke="url(#tutPedimentGlow)"
        strokeWidth="1.5"
      />
      <polygon
        points="275,172 560,94 760,154"
        fill="#070D1D"
        stroke="#DFC07C"
        strokeOpacity="0.32"
        strokeWidth="1"
      />
      {/* Entablature Beam */}
      <rect
        x="248"
        y="180"
        width="525"
        height="34"
        transform="rotate(-8 248 180)"
        fill="#0A1326"
        stroke="url(#tutPedimentGlow)"
        strokeWidth="1.2"
      />
      <text
        x="485"
        y="165"
        transform="rotate(-8 485 165)"
        fill="#EAD39C"
        fillOpacity="0.76"
        fontSize="21"
        fontFamily="Playfair Display, Georgia, serif"
        letterSpacing="8"
        fontWeight="700"
      >
        T.U.T.
      </text>

      {/* Fluted Columns */}
      {[305, 395, 488, 584, 678].map((xPos, idx) => (
        <g key={xPos} opacity={0.94 - idx * 0.06}>
          <rect
            x={xPos - 14}
            y={204 - idx * 10}
            width="36"
            height="12"
            rx="2"
            fill="#14213D"
            stroke="#DFC07C"
            strokeOpacity="0.38"
          />
          <rect
            x={xPos - 10}
            y={216 - idx * 10}
            width="28"
            height="215"
            fill="url(#tutPillarGold)"
            stroke="#DFC07C"
            strokeOpacity="0.22"
          />
          <line x1={xPos - 2} y1={220 - idx * 10} x2={xPos - 2} y2={425 - idx * 10} stroke="#F6E3B0" strokeOpacity="0.3" strokeWidth="1" />
          <line x1={xPos + 6} y1={220 - idx * 10} x2={xPos + 6} y2={425 - idx * 10} stroke="#050914" strokeOpacity="0.45" strokeWidth="1.2" />
          <line x1={xPos + 12} y1={220 - idx * 10} x2={xPos + 12} y2={425 - idx * 10} stroke="#DFC07C" strokeOpacity="0.24" strokeWidth="1" />
          <rect
            x={xPos - 16}
            y={426 - idx * 10}
            width="40"
            height="14"
            rx="2"
            fill="#0F1B35"
            stroke="#DFC07C"
            strokeOpacity="0.34"
          />
        </g>
      ))}

      {/* Grand Marble Steps */}
      <path d="M180 465 L780 390 L780 412 L180 490 Z" fill="#0B1325" stroke="#DFC07C" strokeOpacity="0.22" />
      <path d="M160 490 L780 414 L780 438 L160 515 Z" fill="#080E1D" stroke="#DFC07C" strokeOpacity="0.17" />
      <path d="M140 515 L780 438 L780 468 L140 540 Z" fill="#050914" stroke="#DFC07C" strokeOpacity="0.12" />
    </svg>

    {/* Edge Vignette Mask Blending Artwork Seamlessly */}
    <div
      className="absolute inset-0"
      style={{
        background:
          'linear-gradient(180deg, rgba(4,8,20,0.2) 0%, rgba(4,8,20,0.56) 44%, rgba(4,8,20,0.95) 78%, #040814 100%)'
      }}
    />

    {/* Sovereign Golden Horizon Wave Lines at Base */}
    <svg
      viewBox="0 0 1440 220"
      preserveAspectRatio="none"
      className="absolute bottom-0 inset-x-0 w-full h-24 sm:h-36 opacity-80"
      fill="none"
    >
      <defs>
        <linearGradient id="tutGoldWave" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#C49131" stopOpacity="0.06" />
          <stop offset="32%" stopColor="#EAD39C" stopOpacity="0.65" />
          <stop offset="68%" stopColor="#DFB459" stopOpacity="0.48" />
          <stop offset="100%" stopColor="#94681C" stopOpacity="0.08" />
        </linearGradient>
        <linearGradient id="tutGoldFill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#DFB459" stopOpacity="0.24" />
          <stop offset="100%" stopColor="#040814" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path
        d="M-40 165 C 260 65, 580 215, 960 128 C 1180 78, 1340 145, 1490 95 L 1490 220 L -40 220 Z"
        fill="url(#tutGoldFill)"
      />
      <path
        d="M-40 165 C 260 65, 580 215, 960 128 C 1180 78, 1340 145, 1490 95"
        stroke="url(#tutGoldWave)"
        strokeWidth="1.6"
      />
      <path
        d="M-40 185 C 310 105, 640 220, 1020 148 C 1230 108, 1360 172, 1490 126"
        stroke="url(#tutGoldWave)"
        strokeOpacity="0.48"
        strokeWidth="1"
      />
    </svg>
  </div>
);

export const LoginPage: React.FC<LoginProps> = ({
  tutLogo,
  email,
  setEmail,
  password,
  setPassword,
  confirmPassword,
  setConfirmPassword,
  showPassword,
  setShowPassword,
  authMode,
  setAuthMode,
  handleEmailAuth,
  handleLogin,
  handleForgotPassword,
  isLoggingIn,
  globalError,
  setGlobalError,
  externalAction
}) => {
  const [rememberEmail, setRememberEmail] = useState(() => {
    try {
      return localStorage.getItem('tut_remember_me') === 'true';
    } catch {
      return false;
    }
  });
  const [validationError, setValidationError] = useState<string | null>(null);
  const [pendingMethod, setPendingMethod] = useState<'email' | 'google' | null>(null);
  const [isSendingReset, setIsSendingReset] = useState(false);
  const [resetSuccessEmail, setResetSuccessEmail] = useState<string | null>(null);
  const [capsLockOn, setCapsLockOn] = useState(false);

  // Ensure no legacy biometric / password storage keys remain
  useEffect(() => {
    try {
      localStorage.removeItem('tut_saved_password_encoded');
      localStorage.removeItem('tut_biometric_credential_id');
    } catch {}
  }, []);

  // Reset local button indicator when global login request settles
  useEffect(() => {
    if (!isLoggingIn) {
      setPendingMethod(null);
    }
  }, [isLoggingIn]);

  useEffect(() => {
    if (rememberEmail && authMode === 'login' && !email) {
      try {
        const savedEmail = localStorage.getItem('tut_saved_email');
        if (savedEmail) {
          setEmail(savedEmail);
        }
      } catch {}
    }
  }, [rememberEmail, authMode, email, setEmail]);

  const handleRememberEmailChange = (checked: boolean) => {
    setRememberEmail(checked);
    try {
      localStorage.setItem('tut_remember_me', checked.toString());
      if (!checked) {
        localStorage.removeItem('tut_saved_email');
      }
    } catch {}
  };

  const handleModeSwitch = (modeOption: 'login' | 'signup') => {
    if (modeOption === authMode) return;
    setValidationError(null);
    setGlobalError(null);
    setResetSuccessEmail(null);
    setCapsLockOn(false);
    setConfirmPassword('');
    setAuthMode(modeOption);
  };

  const handlePasswordKeyEvent = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (typeof e.getModifierState === 'function') {
      setCapsLockOn(e.getModifierState('CapsLock'));
    }
  };

  const trimmedEmail = email.trim().toLowerCase();
  const isValidGmail = useMemo(() => isGmailAddress(trimmedEmail), [trimmedEmail]);
  const hasTypedNonGmailOnSignup =
    authMode === 'signup' &&
    trimmedEmail.includes('@') &&
    !isValidGmail;

  const passwordStrength = useMemo(
    () => (authMode === 'signup' ? evaluatePasswordStrength(password) : null),
    [authMode, password]
  );

  const passwordsMatch =
    authMode === 'signup' &&
    confirmPassword.length > 0 &&
    password === confirmPassword;
  const passwordsMismatch =
    authMode === 'signup' &&
    confirmPassword.length > 0 &&
    password !== confirmPassword;

  const onSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLoggingIn) return;
    setValidationError(null);
    setGlobalError(null);
    setResetSuccessEmail(null);

    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setValidationError(
        trimmedEmail
          ? 'Please enter a valid email address.'
          : 'Please enter your email address.'
      );
      return;
    }

    if (authMode === 'signup') {
      if (!isValidGmail) {
        setValidationError('New member accounts must use an official @gmail.com address.');
        return;
      }
      if (password.length < 6) {
        setValidationError('Password must be at least 6 characters.');
        return;
      }
      if (password !== confirmPassword) {
        setValidationError('Passwords do not match. Please verify both fields.');
        return;
      }
    } else if (!password) {
      setValidationError('Please enter your password.');
      return;
    }

    try {
      if (rememberEmail) {
        localStorage.setItem('tut_saved_email', trimmedEmail);
      }
    } catch {}

    setPendingMethod('email');
    await handleEmailAuth(e);
  };

  const onGoogleClick = async () => {
    if (isLoggingIn) return;
    setValidationError(null);
    setGlobalError(null);
    setResetSuccessEmail(null);
    setPendingMethod('google');
    await handleLogin();
  };

  const onForgotClick = async () => {
    if (isLoggingIn || isSendingReset) return;
    setValidationError(null);
    setGlobalError(null);
    setResetSuccessEmail(null);
    setIsSendingReset(true);
    try {
      const sent = await handleForgotPassword();
      if (sent === true && trimmedEmail) {
        setResetSuccessEmail(trimmedEmail);
      }
    } finally {
      setIsSendingReset(false);
    }
  };

  const activeError = validationError || globalError;
  const isEmailBusy = isLoggingIn && pendingMethod !== 'google';
  const isGoogleBusy = isLoggingIn && pendingMethod === 'google';

  return (
    <div className="relative min-h-screen w-full bg-vault-mesh flex flex-col justify-between overflow-x-hidden px-4 sm:px-6 py-4 sm:py-8">
      <SovereignVaultBackdrop />

      {/* Top Institutional Motto Row */}
      <header className="relative z-10 w-full max-w-5xl mx-auto flex flex-col items-end">
        <div className="text-right">
          <p className="font-serif italic text-xs sm:text-sm tracking-wide text-[#EAD39C]">
            Trust <span className="text-[#DFC07C]/60 mx-1">·</span> Unity{' '}
            <span className="text-[#DFC07C]/60 mx-1">·</span> Technology
          </p>
          <div className="mt-1 h-[1.5px] w-full bg-gradient-to-l from-[#EAD39C]/85 via-[#DFC07C]/40 to-transparent rounded-full" />
        </div>
      </header>

      {/* Center Stage: Brand Identity + Sovereign Access Card */}
      <div className="relative z-10 w-full max-w-5xl mx-auto my-auto py-3 sm:py-6 grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-12 items-center">
        {/* Brand Identity Header Column */}
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.32, ease: [0.16, 1, 0.3, 1] }}
          className="lg:col-span-6 space-y-3.5 sm:space-y-5 text-left"
        >
          {/* Real T.U.T. Emblem Shield */}
          <div className="flex items-center gap-3.5 sm:gap-4">
            <div className="relative w-15 h-15 sm:w-20 sm:h-20 rounded-2xl p-[2px] bg-gradient-to-br from-[#FFF1C7] via-[#D4A243] to-[#6E4D12] shadow-[0_14px_38px_rgba(223,192,124,0.28)] shrink-0">
              <div className="w-full h-full rounded-[14px] bg-[#060C1A] border border-white/[0.1] overflow-hidden flex items-center justify-center p-0.5">
                <img
                  src={tutLogo}
                  alt="T.U.T. Official Emblem"
                  className="w-full h-full object-cover rounded-[12px]"
                  referrerPolicy="no-referrer"
                />
              </div>
            </div>

            <div>
              <h1 className="text-3xl sm:text-4xl lg:text-[2.8rem] font-extrabold tracking-tight text-white leading-none">
                T.U.T.
              </h1>
              <p className="font-serif text-base sm:text-xl lg:text-[1.48rem] font-semibold text-gold-gradient tracking-tight mt-1 leading-snug">
                Private Lending Authority
              </p>
            </div>
          </div>

          <div className="space-y-2 max-w-md">
            <p className="text-xs sm:text-sm font-medium text-slate-200/95 tracking-wide">
              Secure <span className="text-[#EAD39C]/80 mx-1">·</span> Smart{' '}
              <span className="text-[#EAD39C]/80 mx-1">·</span> Member-Governed
            </p>
            <div className="h-[1.5px] w-48 sm:w-56 bg-gradient-to-r from-[#F3DC9E]/95 via-[#DFC07C]/40 to-transparent rounded-full" />

            {externalAction === 'loan' && (
              <p className="text-xs font-medium text-blue-200 pt-1 leading-relaxed">
                Sign in with your Gmail member account to continue your loan request.
              </p>
            )}
          </div>

          {/* Desktop-only Concise Governance Note */}
          <div className="hidden lg:grid grid-cols-3 gap-5 pt-5 border-t border-[#DFC07C]/15 max-w-md text-left">
            <div className="space-y-1">
              <div className="flex items-center gap-1.5">
                <Landmark className="w-3.5 h-3.5 text-[#EAD39C]" />
                <p className="text-[11px] font-semibold text-[#F4DFAB]">Zero Usury</p>
              </div>
              <p className="text-[11px] text-slate-400 leading-snug">1:1 member reserve</p>
            </div>
            <div className="space-y-1">
              <div className="flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 text-[#EAD39C]" />
                <p className="text-[11px] font-semibold text-[#F4DFAB]">PIN Card Vault</p>
              </div>
              <p className="text-[11px] text-slate-400 leading-snug">Hardware-grade key lock</p>
            </div>
            <div className="space-y-1">
              <div className="flex items-center gap-1.5">
                <BadgeCheck className="w-3.5 h-3.5 text-[#EAD39C]" />
                <p className="text-[11px] font-semibold text-[#F4DFAB]">Gmail Verified</p>
              </div>
              <p className="text-[11px] text-slate-400 leading-snug">Direct account audit</p>
            </div>
          </div>
        </motion.div>

        {/* Sovereign Access Card Column */}
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.36, delay: 0.05, ease: [0.16, 1, 0.3, 1] }}
          className="lg:col-span-6 w-full max-w-[432px] mx-auto lg:ml-auto lg:mr-0"
        >
          <div
            className="relative overflow-hidden backdrop-blur-2xl rounded-[24px] p-5 sm:p-7 space-y-4 border border-[#DFC07C]/30"
            style={{
              background:
                'linear-gradient(168deg, rgba(16, 24, 46, 0.94) 0%, rgba(8, 13, 27, 0.98) 58%, rgba(5, 9, 19, 0.99) 100%)',
              boxShadow:
                '0 30px 72px -18px rgba(2, 5, 16, 0.94), 0 0 48px -14px rgba(223, 192, 124, 0.18), inset 0 1px 0 rgba(255, 245, 214, 0.22)'
            }}
          >
            {/* Top Champagne Catchlight Rim */}
            <div
              className="pointer-events-none absolute top-0 inset-x-0 h-px"
              style={{
                background: 'linear-gradient(90deg, transparent 8%, rgba(246, 232, 198, 0.62) 50%, transparent 92%)'
              }}
            />
            {/* Subtle Ambient Corner Gold Glow */}
            <div
              className="pointer-events-none absolute inset-0"
              style={{
                background:
                  'radial-gradient(ellipse 75% 45% at 88% 0%, rgba(223, 192, 124, 0.10) 0%, transparent 65%)'
              }}
            />

            {/* Segmented Mode Switch */}
            <div
              role="tablist"
              aria-label="Authentication mode"
              className="relative z-10 grid grid-cols-2 p-1 bg-[#040813]/95 border border-white/[0.08] rounded-xl shadow-[inset_0_2px_5px_rgba(0,0,0,0.7)]"
            >
              {(['login', 'signup'] as const).map((modeOption) => {
                const isActive = authMode === modeOption;
                return (
                  <button
                    key={modeOption}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    disabled={isLoggingIn}
                    onClick={() => handleModeSwitch(modeOption)}
                    className={localCn(
                      'relative min-h-[40px] py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer z-10 whitespace-nowrap disabled:cursor-not-allowed',
                      isActive ? 'text-[#F5E1AC]' : 'text-slate-400 hover:text-slate-200'
                    )}
                  >
                    {isActive && (
                      <motion.div
                        layoutId="loginModePill"
                        transition={{ type: 'spring', stiffness: 460, damping: 36 }}
                        className="absolute inset-0 bg-gradient-to-b from-[#1A2847] to-[#111B33] border border-[#DFC07C]/40 rounded-lg -z-10 shadow-[0_3px_12px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,245,214,0.16)]"
                      />
                    )}
                    {modeOption === 'login' ? 'Sign In' : 'Create Account'}
                  </button>
                );
              })}
            </div>

            {/* Card Header Badge */}
            <div className="relative z-10 flex items-center gap-3.5 pt-0.5 text-left">
              <div className="w-11 h-11 rounded-full bg-gradient-to-b from-[#332714] to-[#0D1528] border border-[#DFC07C]/55 flex items-center justify-center text-[#F3DC9E] shadow-[0_0_24px_rgba(223,192,124,0.22),inset_0_1px_0_rgba(255,245,214,0.28)] shrink-0">
                {authMode === 'login' ? (
                  <UserRound className="w-5 h-5" />
                ) : (
                  <UserPlus className="w-5 h-5" />
                )}
              </div>
              <div className="min-w-0">
                <h2 className="text-lg font-bold text-white tracking-tight leading-tight">
                  {authMode === 'login' ? 'Welcome Back' : 'New Member Account'}
                </h2>
                <p className="text-xs text-slate-400 truncate mt-0.5">
                  {authMode === 'login'
                    ? 'Sign in to access your T.U.T. account'
                    : 'Sign up using an official @gmail.com account'}
                </p>
              </div>
            </div>

            {/* Inline Reset Link Sent Confirmation */}
            <AnimatePresence initial={false}>
              {resetSuccessEmail && !activeError && (
                <motion.div
                  initial={{ opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  role="status"
                  className="p-3 bg-emerald-500/10 border border-emerald-500/30 rounded-xl flex items-start justify-between gap-2 text-emerald-200 text-xs text-left"
                >
                  <div className="flex items-start gap-2 min-w-0">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                    <span className="leading-relaxed">
                      Reset link sent to <strong className="text-emerald-100 font-semibold break-all">{resetSuccessEmail}</strong>. Check your inbox or spam folder.
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setResetSuccessEmail(null)}
                    className="min-w-[28px] min-h-[28px] flex items-center justify-center text-emerald-300/75 hover:text-emerald-100 cursor-pointer shrink-0 rounded-lg"
                    aria-label="Dismiss reset notice"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Error Notice */}
            <AnimatePresence initial={false}>
              {activeError && (
                <motion.div
                  initial={{ opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  role="alert"
                  className="p-3 bg-rose-500/10 border border-rose-500/35 rounded-xl flex items-start justify-between gap-2 text-rose-200 text-xs text-left"
                >
                  <div className="flex items-start gap-2 min-w-0">
                    <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                    <span className="leading-relaxed">{activeError}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setValidationError(null);
                      setGlobalError(null);
                    }}
                    className="min-w-[28px] min-h-[28px] flex items-center justify-center text-rose-300/75 hover:text-rose-100 cursor-pointer shrink-0 rounded-lg"
                    aria-label="Dismiss error"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Form Fields */}
            <form onSubmit={onSubmitForm} noValidate className="space-y-3 text-left">
              {/* Email Input */}
              <div className="space-y-1">
                {authMode === 'signup' && (
                  <div className="flex items-center justify-between px-0.5">
                    <label htmlFor="tut-login-email" className="text-[11px] font-medium text-slate-400">
                      Gmail Registration
                    </label>
                    <span className="text-[11px] font-semibold text-[#EAD39C]">@gmail.com only</span>
                  </div>
                )}
                <div className="relative group">
                  <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center text-slate-400 group-focus-within:text-[#EAD39C] transition-colors pointer-events-none">
                    <Mail className="w-4 h-4" />
                  </span>
                  <input
                    id="tut-login-email"
                    name="email"
                    type="email"
                    inputMode="email"
                    autoComplete={authMode === 'login' ? 'username' : 'email'}
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    required
                    disabled={isLoggingIn}
                    value={email}
                    onChange={(e) => {
                      setValidationError(null);
                      setGlobalError(null);
                      setResetSuccessEmail(null);
                      setEmail(e.target.value);
                    }}
                    placeholder={authMode === 'signup' ? 'yourname@gmail.com' : 'Email Address'}
                    aria-label="Email address"
                    className={localCn(
                      'w-full min-h-[46px] bg-[#040814] border rounded-xl pl-10 py-3 text-sm text-white shadow-[inset_0_2px_6px_rgba(0,0,0,0.65)] focus:outline-none focus:ring-2 transition-all placeholder:text-slate-500 disabled:opacity-60',
                      authMode === 'signup' && isValidGmail ? 'pr-10' : 'pr-4',
                      hasTypedNonGmailOnSignup
                        ? 'border-rose-500/55 focus:border-rose-400 focus:ring-rose-500/15'
                        : 'border-white/[0.11] hover:border-white/[0.2] focus:border-[#DFC07C]/75 focus:ring-[#DFC07C]/15'
                    )}
                  />
                  {authMode === 'signup' && isValidGmail && (
                    <span
                      className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-emerald-400 pointer-events-none"
                      aria-hidden="true"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                    </span>
                  )}
                </div>
                {hasTypedNonGmailOnSignup && (
                  <div className="flex items-center justify-between gap-2 px-0.5 pt-0.5">
                    <p className="text-[11px] text-rose-300">
                      New sign-ups require a @gmail.com address.
                    </p>
                    <button
                      type="button"
                      onClick={() => handleModeSwitch('login')}
                      className="text-[11px] font-semibold text-[#EAD39C] hover:text-[#FFF2CC] underline underline-offset-2 cursor-pointer shrink-0"
                    >
                      Sign In instead
                    </button>
                  </div>
                )}
              </div>

              {/* Password Input */}
              <div className="space-y-1.5">
                <div className="relative group">
                  <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center text-slate-400 group-focus-within:text-[#EAD39C] transition-colors pointer-events-none">
                    <Lock className="w-4 h-4" />
                  </span>
                  <input
                    id="tut-login-password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={authMode === 'login' ? 'current-password' : 'new-password'}
                    required
                    disabled={isLoggingIn}
                    value={password}
                    onKeyDown={handlePasswordKeyEvent}
                    onKeyUp={handlePasswordKeyEvent}
                    onBlur={() => setCapsLockOn(false)}
                    onChange={(e) => {
                      setValidationError(null);
                      setGlobalError(null);
                      setPassword(e.target.value);
                    }}
                    placeholder="Password"
                    aria-label="Password"
                    className="w-full min-h-[46px] bg-[#040814] border border-white/[0.11] hover:border-white/[0.2] focus:border-[#DFC07C]/75 focus:ring-2 focus:ring-[#DFC07C]/15 rounded-xl pl-10 pr-11 py-3 text-sm text-white shadow-[inset_0_2px_6px_rgba(0,0,0,0.65)] focus:outline-none transition-all placeholder:text-slate-500 disabled:opacity-60"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute inset-y-0 right-0 min-w-[44px] pr-1 flex items-center justify-center text-slate-400 hover:text-slate-200 cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>

                {/* Caps Lock Indicator */}
                {capsLockOn && (
                  <p className="flex items-center gap-1.5 text-[11px] text-amber-300 px-0.5">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>Caps Lock is on</span>
                  </p>
                )}

                {/* Password Strength Meter (Signup Only) */}
                {authMode === 'signup' && passwordStrength && password.length > 0 && (
                  <div className="space-y-1 px-0.5 pt-0.5">
                    <div className="grid grid-cols-3 gap-1.5">
                      {[1, 2, 3].map((step) => (
                        <div
                          key={step}
                          className={localCn(
                            'h-1 rounded-full transition-colors duration-200',
                            passwordStrength.score >= step
                              ? passwordStrength.barColor
                              : 'bg-white/[0.08]'
                          )}
                        />
                      ))}
                    </div>
                    <p className={localCn('text-[11px] font-medium', passwordStrength.textColor)}>
                      {passwordStrength.label}
                    </p>
                  </div>
                )}
              </div>

              {/* Confirm Password Field (Signup Only) */}
              <AnimatePresence initial={false}>
                {authMode === 'signup' && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    className="overflow-hidden"
                  >
                    <div className="space-y-1 pt-0.5">
                      <div className="relative group">
                        <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center text-slate-400 group-focus-within:text-[#EAD39C] transition-colors pointer-events-none">
                          <Lock className="w-4 h-4" />
                        </span>
                        <input
                          id="tut-login-confirm-password"
                          name="confirm-password"
                          type={showPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          required
                          disabled={isLoggingIn}
                          value={confirmPassword}
                          onKeyDown={handlePasswordKeyEvent}
                          onKeyUp={handlePasswordKeyEvent}
                          onChange={(e) => {
                            setValidationError(null);
                            setGlobalError(null);
                            setConfirmPassword(e.target.value);
                          }}
                          placeholder="Confirm Password"
                          aria-label="Confirm password"
                          className={localCn(
                            'w-full min-h-[46px] bg-[#040814] border rounded-xl pl-10 pr-10 py-3 text-sm text-white shadow-[inset_0_2px_6px_rgba(0,0,0,0.65)] focus:outline-none focus:ring-2 transition-all placeholder:text-slate-500 disabled:opacity-60',
                            passwordsMismatch
                              ? 'border-rose-500/55 focus:border-rose-400 focus:ring-rose-500/15'
                              : passwordsMatch
                              ? 'border-emerald-500/45 focus:border-emerald-400 focus:ring-emerald-500/15'
                              : 'border-white/[0.11] hover:border-white/[0.2] focus:border-[#DFC07C]/75 focus:ring-[#DFC07C]/15'
                          )}
                        />
                        {passwordsMatch && (
                          <span
                            className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-emerald-400 pointer-events-none"
                            aria-hidden="true"
                          >
                            <CheckCircle2 className="w-4 h-4" />
                          </span>
                        )}
                      </div>
                      {passwordsMismatch && (
                        <p className="text-[11px] text-rose-300 px-0.5">
                          Passwords do not match yet.
                        </p>
                      )}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Remember Email + Forgot Password Row (Login Only) */}
              {authMode === 'login' && (
                <div className="flex items-center justify-between gap-2 pt-0.5 text-xs">
                  <label className="flex items-center gap-2 min-h-[36px] cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={rememberEmail}
                      onChange={(e) => handleRememberEmailChange(e.target.checked)}
                      className="rounded border-[#DFC07C]/45 bg-[#070D1D] text-[#DFB459] accent-[#DFB459] w-4 h-4 cursor-pointer"
                    />
                    <span className="text-slate-300 font-medium">Remember Me</span>
                  </label>
                  <button
                    type="button"
                    disabled={isLoggingIn || isSendingReset}
                    onClick={onForgotClick}
                    className="min-h-[36px] px-1 text-[#EAD39C] hover:text-[#FFF2CC] font-medium cursor-pointer transition-colors disabled:opacity-50"
                  >
                    {isSendingReset ? 'Sending link...' : 'Forgot Password?'}
                  </button>
                </div>
              )}

              {/* Primary Submit Button */}
              <button
                type="submit"
                disabled={isLoggingIn || hasTypedNonGmailOnSignup}
                className="w-full min-h-[48px] py-3 px-4 rounded-xl gold-cta-gradient text-[#080E1B] text-sm font-bold tracking-tight transition-all active:scale-[0.985] cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed flex items-center justify-center gap-2 whitespace-nowrap mt-1"
              >
                {isEmailBusy ? (
                  <div className="w-4 h-4 border-2 border-[#080E1B] border-t-transparent rounded-full animate-spin" />
                ) : authMode === 'login' ? (
                  <LogIn className="w-4 h-4 stroke-[2.25]" />
                ) : (
                  <UserPlus className="w-4 h-4 stroke-[2.25]" />
                )}
                <span>
                  {isEmailBusy
                    ? authMode === 'login'
                      ? 'Signing In...'
                      : 'Creating Account...'
                    : authMode === 'login'
                    ? 'Login'
                    : 'Create Gmail Account'}
                </span>
              </button>
            </form>

            {/* Seamless Gradient Hairline Divider */}
            <div className="relative z-10 flex items-center gap-3 py-0.5">
              <div className="flex-1 h-px bg-gradient-to-r from-transparent via-white/[0.08] to-[#DFC07C]/25" />
              <span className="text-[11px] font-medium text-slate-400 whitespace-nowrap">
                or continue with
              </span>
              <div className="flex-1 h-px bg-gradient-to-l from-transparent via-white/[0.08] to-[#DFC07C]/25" />
            </div>

            {/* Smart Single Gmail OAuth Button with Suggested Tag */}
            <button
              onClick={onGoogleClick}
              disabled={isLoggingIn}
              type="button"
              className="relative z-10 w-full min-h-[48px] flex items-center justify-between gap-2.5 bg-gradient-to-r from-[#111C35]/95 via-[#0B1224]/95 to-[#141E38]/95 hover:from-[#162444] hover:to-[#19274A] border border-[#DFC07C]/35 hover:border-[#EAD39C]/70 text-white py-3 px-4 rounded-xl text-xs font-semibold transition-all active:scale-[0.985] cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed whitespace-nowrap shadow-[0_10px_24px_-10px_rgba(223,192,124,0.22),inset_0_1px_0_rgba(255,245,214,0.12)]"
            >
              <span className="w-[62px] hidden sm:inline-flex shrink-0" aria-hidden="true" />
              <span className="flex items-center justify-center gap-2.5 min-w-0">
                {isGoogleBusy ? (
                  <div className="w-4 h-4 border-2 border-[#EAD39C] border-t-transparent rounded-full animate-spin shrink-0" />
                ) : (
                  <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                    <path fill="#EA4335" d="M12 5.04c1.61 0 3.06.55 4.2 1.64l3.15-3.15C17.45 1.68 14.9 1 12 1 7.35 1 3.4 3.65 1.55 7.5l3.65 2.85C6.1 7.15 8.8 5.04 12 5.04z" />
                    <path fill="#4285F4" d="M23.5 12.25c0-.82-.07-1.61-.21-2.38H12v4.51h6.46c-.28 1.48-1.12 2.73-2.38 3.58l3.65 2.85c2.14-1.98 3.77-4.89 3.77-8.56z" />
                    <path fill="#FBBC05" d="M5.2 14.65c-.25-.75-.4-1.55-.4-2.4s.15-1.65.4-2.4L1.55 7.5C.55 9.5 0 11.7 0 14s.55 4.5 1.55 6.5l3.65-2.85z" />
                    <path fill="#34A853" d="M12 23c3.24 0 5.97-1.08 7.96-2.92l-3.65-2.85c-1.1.74-2.52 1.18-4.31 1.18-3.2 0-5.9-2.11-6.8-5.31L1.55 15.95C3.4 19.8 7.35 23 12 23z" />
                  </svg>
                )}
                <span>
                  {isGoogleBusy
                    ? 'Connecting Gmail...'
                    : authMode === 'signup'
                    ? 'Sign Up with Gmail'
                    : 'Continue with Gmail'}
                </span>
              </span>
              <span className="shrink-0 inline-flex items-center px-2 py-0.5 rounded-md bg-[#EAD39C]/15 border border-[#EAD39C]/35 text-[10px] font-semibold tracking-wide text-[#F4DFAB]">
                Suggested
              </span>
            </button>
          </div>
        </motion.div>
      </div>

      {/* Bottom Security Guarantee & Footer */}
      <footer className="relative z-10 w-full max-w-[432px] lg:max-w-5xl mx-auto pt-3 space-y-3">
        <div className="max-w-[432px] mx-auto lg:ml-auto lg:mr-0 px-4 py-3 rounded-2xl bg-[#070E1F]/92 border border-[#DFC07C]/15 backdrop-blur-md flex items-center justify-between gap-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-7 h-7 rounded-lg bg-emerald-500/12 border border-emerald-400/25 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
            </div>
            <p className="text-[11px] sm:text-xs text-slate-300 leading-snug text-left">
              Your information is always secure with T.U.T.
            </p>
          </div>
          <Lock className="w-4 h-4 text-[#EAD39C] shrink-0" />
        </div>

        <div className="flex items-center justify-center gap-3 text-[11px] text-[#EAD39C]/90 font-medium">
          <span className="h-px w-10 sm:w-16 bg-gradient-to-r from-transparent to-[#DFC07C]/45" />
          <span>T.U.T. Group of Services</span>
          <span className="h-px w-10 sm:w-16 bg-gradient-to-l from-transparent to-[#DFC07C]/45" />
        </div>
      </footer>
    </div>
  );
};
