import React, { useEffect, useState } from 'react';
import { User } from '@supabase/supabase-js';
import { X, Flame, ArrowUpRight, Check, ShieldCheck, Trash2 } from 'lucide-react';
import {
  proctorApi,
  readProctoringPreference,
  writeProctoringPreference,
} from '../services/proctorApi';
import { Avatar, AvatarImage, AvatarFallback } from './Avatar';
import { getUserAvatarUrl } from '../utils/avatar';
import { humanizeError } from '../utils/errorMessages';

interface ProfileSettingsModalProps {
  user: User;
  onClose: () => void;
  onAvatarUpdate?: (newAvatarUrl: string) => void;
  onDisplayNameUpdate?: (newName: string) => Promise<void> | void;
  streakDays?: number;
  onNavigateToAnalytics?: () => void;
}

const ProfileSettingsModal: React.FC<ProfileSettingsModalProps> = ({
  user,
  onClose,
  onDisplayNameUpdate,
  streakDays = 0,
  onNavigateToAnalytics,
}) => {
  const initialName = user.user_metadata?.full_name || user.email?.split('@')[0] || 'Learner';
  const [displayName, setDisplayName] = useState(initialName);
  const [isSaving, setIsSaving] = useState(false);
  const [saveStatus, setSaveStatus] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [proctoringDefault, setProctoringDefault] = useState<boolean>(() =>
    readProctoringPreference(user?.id)
  );
  const [faceEnrolled, setFaceEnrolled] = useState<boolean>(false);
  const [isDeletingFace, setIsDeletingFace] = useState<boolean>(false);
  const [proctoringStatus, setProctoringStatus] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void proctorApi
      .getProfile()
      .then((profile) => {
        if (!cancelled) setFaceEnrolled(Boolean(profile.enrolled));
      })
      .catch(() => {
        // Non-blocking when offline
      });
    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  const handleToggleProctoringDefault = () => {
    const next = !proctoringDefault;
    setProctoringDefault(next);
    writeProctoringPreference(next, user?.id);
    setProctoringStatus(next ? 'Proctored mode enabled by default.' : 'Proctored mode turned off.');
  };

  const handleDeleteFaceProfile = async () => {
    setIsDeletingFace(true);
    setProctoringStatus(null);
    try {
      await proctorApi.deleteProfile();
      setFaceEnrolled(false);
      setProctoringDefault(false);
      writeProctoringPreference(false, user?.id);
      setProctoringStatus('Face profile deleted from your account.');
    } catch {
      setProctoringStatus('Could not delete face profile right now.');
    } finally {
      setIsDeletingFace(false);
    }
  };

  useEffect(() => {
    setDisplayName(initialName);
  }, [initialName]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const effectiveName = displayName.trim() || initialName;
  const avatarUrl = getUserAvatarUrl(effectiveName);
  const fallbackName = (effectiveName || 'A').slice(0, 2).toUpperCase();

  const handleSaveName = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSaveStatus(null);

    const cleaned = displayName.trim().replace(/\s+/g, ' ');
    if (cleaned.length < 2 || cleaned.length > 60) {
      setErrorMessage('Display name must be between 2 and 60 characters.');
      return;
    }

    if (!onDisplayNameUpdate) return;
    setIsSaving(true);
    try {
      await onDisplayNameUpdate(cleaned);
      setSaveStatus('Display name updated.');
    } catch (err) {
      setErrorMessage(humanizeError(err, 'profile_update'));
    } finally {
      setIsSaving(false);
    }
  };

  const handleOpenAnalytics = () => {
    onClose();
    if (onNavigateToAnalytics) {
      onNavigateToAnalytics();
    }
  };

  return (
    <div
      className="fixed inset-0 bg-[#1e1e1c]/70 backdrop-blur-sm flex justify-center items-center z-50 p-4 animate-fade-in"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="profile-settings-title"
    >
      <div
        className="bg-card text-card-foreground border border-border rounded-none shadow-2xl w-full max-w-md max-h-[90vh] flex flex-col transition-colors duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex justify-between items-center p-4 border-b border-border sticky top-0 bg-card/90 backdrop-blur-sm transition-colors duration-200">
          <h2 id="profile-settings-title" className="text-lg font-bold text-foreground transition-colors duration-200">
            Account &amp; Streak
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="p-1.5 rounded-none border border-transparent hover:border-border text-muted-foreground hover:text-foreground hover:bg-muted transition-colors duration-200"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="overflow-y-auto p-6 text-foreground leading-relaxed transition-colors duration-200 flex flex-col gap-5">
          {/* Identity Summary */}
          <div className="flex items-center gap-4">
            <Avatar className="h-16 w-16 ring-1 ring-border shrink-0">
              <AvatarImage src={avatarUrl} alt={effectiveName} />
              <AvatarFallback className="text-base">{fallbackName}</AvatarFallback>
            </Avatar>
            <div className="min-w-0 flex-1">
              <h3 className="text-base font-semibold text-foreground truncate">{initialName}</h3>
              <p className="text-xs font-mono text-muted-foreground truncate mt-0.5">
                {user.email || 'Active Member'}
              </p>
            </div>
          </div>

          {/* Active Study Streak + Analytics Link */}
          <div className="p-4 bg-muted/50 border border-border flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="size-9 bg-primary text-primary-foreground flex items-center justify-center shrink-0">
                <Flame className="size-4" aria-hidden="true" />
              </div>
              <div className="flex flex-col">
                <span className="text-sm font-semibold text-foreground">
                  {streakDays} {streakDays === 1 ? 'Day' : 'Days'} Streak
                </span>
                <span className="text-[11px] font-mono text-muted-foreground">
                  {streakDays > 0 ? 'Keep your momentum going' : 'Complete an exam to start'}
                </span>
              </div>
            </div>

            {onNavigateToAnalytics && (
              <button
                type="button"
                onClick={handleOpenAnalytics}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-card border border-border text-foreground hover:bg-accent transition-colors shrink-0"
              >
                <span>Analytics</span>
                <ArrowUpRight className="size-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          {/* Update Display Name Form */}
          <form onSubmit={handleSaveName} className="flex flex-col gap-2.5 pt-2 border-t border-border">
            <label
              htmlFor="profile-display-name"
              className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground"
            >
              Display Name
            </label>
            <div className="flex items-center gap-2">
              <input
                id="profile-display-name"
                type="text"
                value={displayName}
                onChange={(e) => {
                  setDisplayName(e.target.value);
                  setSaveStatus(null);
                  setErrorMessage(null);
                }}
                maxLength={60}
                placeholder="Enter your display name"
                className="flex-1 min-w-0 px-3 py-2 text-sm bg-background border border-input text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary focus:ring-1 focus:ring-ring"
              />
              <button
                type="submit"
                disabled={isSaving || displayName.trim() === initialName.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-primary text-primary-foreground border border-primary hover:bg-primary/90 transition-colors disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
              >
                <Check className="size-3.5" aria-hidden="true" />
                <span>{isSaving ? 'Saving...' : 'Save'}</span>
              </button>
            </div>
            {saveStatus && (
              <p className="text-xs font-mono text-foreground" role="status">
                [OK] {saveStatus}
              </p>
            )}
            {errorMessage && (
              <p className="text-xs text-destructive" role="alert">
                {errorMessage}
              </p>
            )}
          </form>

          {/* Optional Proctoring & Face Biometric Privacy */}
          <div className="pt-4 border-t border-border space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="size-4 text-foreground" aria-hidden="true" />
                <div>
                  <p className="text-xs font-semibold text-foreground">Proctored Exam Mode</p>
                  <p className="text-[11px] text-muted-foreground">
                    Local in-browser face verification. Turn on or off anytime.
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Proctored mode"
                aria-pressed={proctoringDefault}
                onClick={handleToggleProctoringDefault}
                className={`px-3 py-1.5 text-xs font-mono border transition-colors ${
                  proctoringDefault
                    ? 'bg-primary text-primary-foreground border-primary'
                    : 'bg-muted/50 text-foreground border-border hover:bg-muted'
                }`}
              >
                {proctoringDefault ? 'ON' : 'OFF'}
              </button>
            </div>

            {faceEnrolled && (
              <div className="flex items-center justify-between gap-2 p-2.5 bg-muted/40 border border-border">
                <span className="text-[11px] text-muted-foreground">
                  128-d face embedding stored on your account
                </span>
                <button
                  type="button"
                  disabled={isDeletingFace}
                  onClick={() => void handleDeleteFaceProfile()}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium border border-destructive/50 text-destructive hover:bg-destructive/10 disabled:opacity-40 transition-colors"
                >
                  <Trash2 className="size-3" aria-hidden="true" />
                  <span>{isDeletingFace ? 'Deleting...' : 'Delete face profile'}</span>
                </button>
              </div>
            )}

            {proctoringStatus && (
              <p className="text-[11px] font-mono text-foreground" role="status">
                [OK] {proctoringStatus}
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default ProfileSettingsModal;
