// src/pages/owner/OwnerLogin.jsx
import React, { useState, useEffect } from 'react';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import {
  ShieldCheck,
  Mail,
  Lock,
  Eye,
  EyeOff,
  ArrowRight,
  AlertCircle,
  Database,
  CheckCircle2
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { useToast } from '../../contexts/ToastContext';

const REQUIRED_OWNER_ENV_KEYS = [
  'VITE_OWNER_FIREBASE_API_KEY',
  'VITE_OWNER_FIREBASE_AUTH_DOMAIN',
  'VITE_OWNER_FIREBASE_PROJECT_ID',
  'VITE_OWNER_FIREBASE_STORAGE_BUCKET',
  'VITE_OWNER_FIREBASE_MESSAGING_SENDER_ID',
  'VITE_OWNER_FIREBASE_APP_ID',
  'VITE_OWNER_FIREBASE_DATABASE_URL'
];

export function OwnerLogin() {
  const navigate = useNavigate();
  const location = useLocation();
  const { showError, showSuccess } = useToast();
  const {
    isOwnerFirebaseConfigured,
    ownerAuthenticated,
    ownerLoading,
    ownerLogin
  } = useAuth();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!ownerLoading && ownerAuthenticated) {
      const from = location.state?.from?.pathname;
      navigate(from && from.startsWith('/owner') && from !== '/owner/login' ? from : '/owner/dashboard', {
        replace: true
      });
    }
  }, [ownerLoading, ownerAuthenticated, location.state, navigate]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const cleanEmail = email.trim().toLowerCase();
    const cleanPassword = password.trim();
    if (!cleanEmail || !cleanPassword) {
      setErrorMsg('Please enter your Owner email and password.');
      return;
    }

    setSubmitting(true);
    setErrorMsg('');
    try {
      await ownerLogin(cleanEmail, cleanPassword);
      showSuccess('Signed in to Platform Owner Console');
      navigate('/owner/dashboard', { replace: true });
    } catch (err) {
      let msg = err.message || 'Owner authentication failed.';
      if (err.code === 'auth/operation-not-allowed') {
        msg = 'Email/Password sign-in is not enabled in cambus-owner-114af Firebase Console (Authentication -> Sign-in method).';
      } else if (err.code === 'auth/invalid-credential' || err.code === 'auth/wrong-password') {
        msg = 'Incorrect email or password for Owner account.';
      } else if (err.code === 'auth/user-not-found') {
        msg = 'No Owner account found in the Owner Control-Plane Firebase.';
      }
      setErrorMsg(msg);
      showError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col justify-between font-sans">
      <header className="px-4 sm:px-6 py-3.5 flex items-center justify-between border-b border-slate-200/80 bg-white">
        <Link to="/" className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-2xl bg-blue-600 flex items-center justify-center text-white shadow-sm">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <span className="font-bold text-sm text-slate-900 block leading-tight">Cambus Connect</span>
            <span className="text-[10px] text-slate-500 font-medium">Platform Owner Control Plane</span>
          </div>
        </Link>
        <Link
          to="/login"
          className="text-xs font-semibold text-slate-600 hover:text-blue-600 transition-colors"
        >
          Campus Portal Login →
        </Link>
      </header>

      <main className="flex-1 flex items-center justify-center p-4 my-6">
        <div className="w-full max-w-lg space-y-5">
          <div className="text-center space-y-1.5">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
              Platform Owner Console
            </h1>
            <p className="text-xs text-slate-500">
              Isolated SaaS control plane for provisioning new institutes with dedicated Firebase projects.
            </p>
          </div>

          {!isOwnerFirebaseConfigured ? (
            <Card className="p-6 space-y-4 border-amber-200 bg-white shadow-sm">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 border border-amber-200 flex items-center justify-center shrink-0">
                  <Database className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <h2 className="text-sm font-bold text-slate-900">
                    Dedicated Owner Firebase Not Connected Yet
                  </h2>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    The Owner Portal is intentionally isolated from existing campus Firebases (such as IIST).
                    No new institutes or owner credentials will be written into your existing campus Firebase.
                  </p>
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Add these variables to .env / Vercel when ready
                </p>
                <div className="space-y-1 font-mono text-[11px] text-slate-800">
                  {REQUIRED_OWNER_ENV_KEYS.map((key) => (
                    <div key={key} className="truncate">{key}=...</div>
                  ))}
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-blue-50/70 border border-blue-200 text-xs text-blue-900 space-y-1.5">
                <div className="font-semibold flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-blue-600 shrink-0" />
                  Setup Checklist for New Owner Firebase
                </div>
                <ol className="list-decimal list-inside space-y-1 text-[11px] text-blue-800">
                  <li>Create a separate Firebase project for the Owner Control Plane.</li>
                  <li>Enable Email/Password Auth and create your Owner user in Firebase Auth.</li>
                  <li>Add a Firestore document at <code className="font-mono">/users/{'{owner-email}'}</code> with <code className="font-mono">role: "owner"</code>.</li>
                  <li>Add the <code className="font-mono">VITE_OWNER_FIREBASE_*</code> keys to <code className="font-mono">.env</code> / Vercel and redeploy.</li>
                </ol>
              </div>
            </Card>
          ) : (
            <Card className="p-6 shadow-sm bg-white border-slate-200">
              <form onSubmit={handleSubmit} className="space-y-4">
                {errorMsg && (
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{errorMsg}</span>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Owner Email
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="owner@yourdomain.com"
                      autoComplete="email"
                      className="w-full pl-10 pr-4 py-2.5 text-sm bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                      required
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Password
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter Owner password"
                      autoComplete="current-password"
                      className="w-full pl-10 pr-10 py-2.5 text-sm bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  isLoading={submitting}
                  className="w-full justify-center"
                >
                  <span>Sign In to Owner Console</span>
                  <ArrowRight className="w-4 h-4 ml-1.5" />
                </Button>
              </form>
            </Card>
          )}
        </div>
      </main>

      <footer className="py-4 text-center text-[11px] text-slate-400 border-t border-slate-200/70 bg-white">
        Cambus Connect · Multi-Tenant Control Plane
      </footer>
    </div>
  );
}

export default OwnerLogin;
