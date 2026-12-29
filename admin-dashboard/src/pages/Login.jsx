import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { WorkspaceHero } from '../components/WorkspaceHero';
import { FormField } from '../components/FormField';
import { settingsApi } from '../services/api';
import { isUsableLoginBg, isVideoLoginBg, loginBgOpacity } from '../utils/loginBackground';
import '../styles/workspace.css';
import {
  Lock,
  AlertCircle,
  Loader2,
  CheckCircle2,
  Eye,
  EyeOff,
} from 'lucide-react';

// The background photo chosen in Settings → Store Identity. It only appears
// once fully downloaded (then fades in), so a slow photo never shows half
// drawn; with none set, or if it fails, the default backdrop stays.
function useLoginBackground() {
  const [background, setBackground] = useState(null);
  useEffect(() => {
    let cancelled = false;
    settingsApi.getPublic({ fresh: true })
      .then((settings) => {
        const url = settings?.admin_login_bg_url;
        if (cancelled || !isUsableLoginBg(url)) return;
        const shade = loginBgOpacity(settings.admin_login_bg_dim);
        if (isVideoLoginBg(url)) {
          // A <video> can't be preloaded via Image(); show it straight away
          // (it autoplays muted and loops once it has buffered).
          if (!cancelled) setBackground({ url, shade, isVideo: true });
          return;
        }
        const img = new window.Image();
        img.onload = () => {
          if (!cancelled) setBackground({ url, shade, isVideo: false });
        };
        img.src = url;
      })
      .catch(() => { /* keep the default backdrop */ });
    return () => { cancelled = true; };
  }, []);
  return background;
}

export function Login() {
  const background = useLoginBackground();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(false);
  // Password visibility toggle — matches the customer-facing auth pages
  // (login/register/reset) which already have this for parity across the
  // product. aria-pressed updates alongside the icon so screen readers
  // announce the state change.
  const [showPassword, setShowPassword] = useState(false);
  
  const { login } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  function getSafeReturnPath() {
    const raw = searchParams.get('returnTo') || '';
    if (!raw || !raw.startsWith('/admin') || raw.includes('//') || raw.includes(':')) return '/';
    return raw.replace(/^\/admin\/?/, '/') || '/';
  }

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    try {
      await login(email, password);
      setSuccess(true);
      setTimeout(() => {
        navigate(getSafeReturnPath());
      }, 1500);
    } catch (err) {
      setError(err.message || 'Invalid administrative credentials.');
      setLoading(false);
    }
  };

  return (
    <div className="theme-dark">
      <div className={`login-container-classic${background ? ' has-bg' : ''}`}>
        {background && (
          <div className="login-bg" aria-hidden="true">
            {background.isVideo
              ? <video className="login-bg__img" src={background.url} autoPlay muted loop playsInline />
              : <img className="login-bg__img" src={background.url} alt="" />}
            <div className="login-bg__shade" style={{ opacity: background.shade }} />
          </div>
        )}

        {/* Background Decor */}
        <div className="login-dark-deco-radial"></div>
        <div className="login-dark-deco-line-top"></div>
        <div className="login-dark-deco-line-bottom"></div>

        <div className="login-card-classic">
          <WorkspaceHero
            icon={Lock}
            eyebrow="TOCA"
            title="Admin Portal"
            sub="Restricted access, authorised personnel only"
          />

          <form onSubmit={handleSubmit} className="login-form-classic">
            {error && (
              <div className="classic-alert alert--danger animate-shake" role="alert">
                <AlertCircle size={14} />
                <span>{error}</span>
              </div>
            )}

            {success && (
              <div className="classic-alert alert--success" role="status">
                <CheckCircle2 size={14} />
                <span>Identity Verified. Entering Portal...</span>
              </div>
            )}

            <FormField label="Email Address">
              <input
                id="admin-email"
                type="email"
                placeholder="admin@toca.co.za"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={loading || success}
                autoComplete="email"
              />
            </FormField>

            <div className="form-field">
              <label className="form-field__label" htmlFor="admin-password">Password</label>
              <div className="classic-input-wrap">
                <input
                  id="admin-password"
                  type={showPassword ? 'text' : 'password'}
                  className="form-input classic-input--with-affix"
                  placeholder="••••••••"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={loading || success}
                  autoComplete="current-password"
                />
                <button
                  type="button"
                  className="classic-input-affix"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  aria-pressed={showPassword}
                  aria-controls="admin-password"
                  disabled={loading || success}
                  tabIndex={0}
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>

            <div className="classic-form-options">
              <label className="classic-checkbox-container">
                <input 
                  type="checkbox" 
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                />
                <span className="classic-checkmark"></span>
                Remember My Scent
              </label>
              <a href="#" className="classic-forgot-link">Forgot?</a>
            </div>

            <button 
              type="submit" 
              className={`btn btn--primary classic-login-btn ${loading ? 'loading' : ''}`}
              disabled={loading || success}
            >
              {loading ? <Loader2 className="animate-spin" size={18} aria-label="Signing in" /> : <span>Enter</span>}
            </button>
          </form>

          <p className="portal-footer-mark">✦ PRIVATE DASHBOARD ✦</p>
        </div>

        <style dangerouslySetInnerHTML={{ __html: `
          .login-container-classic {
            min-height: 100vh;
            min-height: 100dvh;   /* handles mobile browser URL-bar chrome */
            background: var(--bg-page);
            display: flex;
            align-items: center; justify-content: center;
            position: relative; overflow: hidden;
            padding: var(--sp-5);
          }

          .login-dark-deco-radial {
            position: absolute; inset: 0; pointer-events: none;
            background: radial-gradient(ellipse 60% 50% at 20% 50%, rgba(var(--y-rgb), 0.07) 0%, transparent 70%),
                        radial-gradient(ellipse 40% 60% at 80% 30%, rgba(var(--y-rgb), 0.05) 0%, transparent 60%);
          }
          .login-dark-deco-line-top {
            position: absolute; top: 0; left: 0; right: 0; height: 2px;
            background: linear-gradient(90deg, transparent, var(--y-base), transparent);
            opacity: 0.4;
          }
          .login-dark-deco-line-bottom {
            position: absolute; bottom: 0; left: 0; right: 0; height: 1px;
            background: linear-gradient(90deg, transparent, rgba(var(--y-rgb), 0.3), transparent);
          }

          .login-card-classic {
            width: 100%; max-width: 440px;
            background: var(--bg-glass);
            backdrop-filter: blur(2px);
            border: 1px solid rgba(var(--y-rgb), 0.2);
            box-shadow: var(--sh-xl), inset 0 1px 0 rgba(var(--y-rgb), 0.1);
            padding: var(--sp-7, 48px) var(--sp-6);
            text-align: center;
            border-radius: var(--r);
            position: relative; z-index: 10;
          }

          /* Uploaded background photo (Settings → Store Identity). The shade
             is the page colour laid over the photo at the chosen strength;
             the card blurs what's behind it so the form stays readable on
             a busy photo. */
          .login-bg {
            position: absolute; inset: 0; pointer-events: none;
            animation: login-bg-in .9s var(--ease, ease) both;
          }
          .login-bg__img { width: 100%; height: 100%; object-fit: cover; display: block; }
          .login-bg__shade { position: absolute; inset: 0; background: var(--bg-page); }
          @keyframes login-bg-in { from { opacity: 0; } to { opacity: 1; } }
          @media (prefers-reduced-motion: reduce) { .login-bg { animation: none; } }
          /* Over a photo the card turns to frosted glass: half see-through,
             with a strong blur so the photo shows as colour and light but
             never competes with the text. The fields go glassy to match. */
          .login-container-classic.has-bg .login-card-classic {
            background: rgba(12, 12, 12, .5);
            -webkit-backdrop-filter: blur(18px) saturate(1.15);
            backdrop-filter: blur(18px) saturate(1.15);
            border-color: rgba(var(--y-rgb), .28);
          }
          .login-container-classic.has-bg .login-card-classic .form-input {
            background: rgba(0, 0, 0, .3);
          }
          /* The browser paints saved-password fields solid blue-grey; hold
             that colour off so they stay glass like the rest of the card. */
          .login-container-classic.has-bg .login-card-classic .form-input:-webkit-autofill,
          .login-container-classic.has-bg .login-card-classic .form-input:-webkit-autofill:hover,
          .login-container-classic.has-bg .login-card-classic .form-input:-webkit-autofill:focus {
            -webkit-text-fill-color: var(--text-primary);
            caret-color: var(--text-primary);
            transition: background-color 100000s ease-in-out 0s;
          }
          .login-container-classic.has-bg .classic-checkmark { background: rgba(0, 0, 0, .3); }

          .login-card-classic .ws-hero { margin-bottom: var(--sp-6); }
          .login-card-classic .form-field { text-align: left; }

          /* Password visibility toggle. Wrapper positions the eye button inside
             the input's right edge; --with-affix reserves the space so the dots
             don't slide under the icon. Icon tracks aria-pressed: muted when
             hidden, gold when visible. Same behaviour pattern as the customer
             site's /js/password-toggle.js. */
          .classic-input-wrap { position: relative; display: block; }
          .classic-input--with-affix { padding-right: 44px; }
          .classic-input-affix {
            position: absolute;
            top: 50%;
            right: 2px;
            transform: translateY(-50%);
            background: none;
            border: none;
            padding: 6px;
            width: 40px; height: 40px;
            display: inline-flex; align-items: center; justify-content: center;
            color: var(--text-muted);
            cursor: pointer;
            border-radius: var(--r);
            transition: color var(--t-fast, .18s) var(--ease, ease);
          }
          .classic-input-affix:hover { color: var(--y-base); }
          .classic-input-affix:focus-visible {
            outline: 2px solid var(--y-base);
            outline-offset: 2px;
          }
          .classic-input-affix[aria-pressed="true"] { color: var(--y-base); }
          .classic-input-affix:disabled { opacity: 0.5; cursor: not-allowed; }

          .classic-form-options {
            display: flex; justify-content: space-between; align-items: center;
            font-size: .75rem; margin-bottom: var(--sp-6);
          }
          .classic-checkbox-container { display: flex; align-items: center; gap: var(--sp-2); cursor: pointer; color: var(--text-muted); position: relative; }
          .classic-checkbox-container input { position: absolute; opacity: 0; width: 16px; height: 16px; margin: 0; cursor: pointer; }
          .classic-checkmark {
            flex-shrink: 0; width: 16px; height: 16px; border-radius: var(--r);
            background: var(--bg-elevated); border: 1px solid var(--border-strong);
            transition: all 0.2s; position: relative;
          }
          .classic-checkbox-container:hover .classic-checkmark { border-color: var(--y-base); }
          .classic-checkbox-container input:checked ~ .classic-checkmark { background: var(--y-base); border-color: var(--y-base); }
          .classic-checkmark::after {
            content: ''; position: absolute; display: none;
            left: 5px; top: 1px; width: 4px; height: 8px;
            border: solid var(--bg-page); border-width: 0 2px 2px 0; transform: rotate(45deg);
          }
          .classic-checkbox-container input:checked ~ .classic-checkmark::after { display: block; }
          .classic-checkbox-container input:focus-visible ~ .classic-checkmark { outline: none; box-shadow: 0 0 0 3px var(--y-glow); }
          .classic-forgot-link { color: var(--y-base); text-decoration: none; font-weight: 500; }

          .classic-login-btn {
            width: 100%; height: var(--tap);
            text-transform: uppercase; letter-spacing: .2em; font-size: .75rem;
            font-weight: 500; border-radius: var(--r);
          }

          .portal-footer-mark {
            margin-top: var(--sp-6); font-size: .62rem; letter-spacing: .1em;
            color: var(--text-muted); opacity: .6;
          }

          .classic-alert {
            margin-bottom: var(--sp-4); padding: var(--sp-3) var(--sp-4);
            display: flex; align-items: center; gap: var(--sp-3);
            font-size: .8rem; border-radius: var(--r); text-align: left;
          }
          .alert--danger { background: rgba(var(--bad-rgb), 0.09); border: 1px solid rgba(var(--bad-rgb), 0.4); color: var(--error); }
          .alert--success { background: rgba(var(--ok-rgb), 0.09); border: 1px solid rgba(var(--ok-rgb), 0.4); color: var(--success); }

          @media (max-width: 480px) {
            .login-card-classic { padding: var(--sp-6) var(--sp-4); }
          }
        `}} />
      </div>
    </div>
  );
}

export default Login;
