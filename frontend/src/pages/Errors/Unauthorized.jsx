import React from 'react';
import { useNavigate } from 'react-router-dom';

/**
 * Unauthorized (401 Unauthorized) — User is unauthenticated or session expired.
 */
export default function Unauthorized() {
    const navigate = useNavigate();

    const handleGoToLogin = () => {
        sessionStorage.clear();
        localStorage.removeItem('auth_token');
        localStorage.removeItem('auth_user');
        window.dispatchEvent(new Event('auth_user_updated'));
        navigate('/login');
    };

    return (
        <div
            style={{
                minHeight: '100vh',
                width: '100%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: 'var(--bg-main, #F8FAFC)',
                padding: '40px 24px',
                boxSizing: 'border-box',
                fontFamily: "var(--font-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif)",
            }}
        >
            <div
                style={{
                    width: '100%',
                    maxWidth: '820px',
                    backgroundColor: 'var(--bg-card, #FFFFFF)',
                    borderRadius: '20px',
                    border: '1px solid var(--border, #E2E8F0)',
                    boxShadow: '0 20px 40px -15px rgba(0, 0, 0, 0.06), 0 1px 3px rgba(0, 0, 0, 0.04)',
                    padding: '60px 56px',
                    textAlign: 'center',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    boxSizing: 'border-box',
                }}
            >
                {/* Big Bold 401 Typography */}
                <div
                    style={{
                        fontSize: '84px',
                        fontWeight: '900',
                        lineHeight: '1',
                        letterSpacing: '-0.04em',
                        color: '#EA580C',
                        marginBottom: '12px',
                        userSelect: 'none',
                    }}
                >
                    401
                </div>

                {/* Status Badge */}
                <div
                    style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                        padding: '4px 12px',
                        borderRadius: '9999px',
                        backgroundColor: 'var(--badge-orange-bg, #FFF7ED)',
                        border: '1px solid var(--badge-orange-border, #FFEDD5)',
                        color: 'var(--badge-orange-text, #C2410C)',
                        fontSize: '12px',
                        fontWeight: '700',
                        textTransform: 'uppercase',
                        letterSpacing: '0.05em',
                        marginBottom: '16px',
                    }}
                >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                        <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                        <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                    </svg>
                    <span>Authentication Required</span>
                </div>

                {/* Title */}
                <h1
                    style={{
                        margin: '0 0 12px 0',
                        fontSize: '28px',
                        fontWeight: '700',
                        color: 'var(--text-primary, #0F172A)',
                        letterSpacing: '-0.02em',
                    }}
                >
                    401 Unauthorized — Please Sign In
                </h1>

                {/* Subtitle / Description */}
                <p
                    style={{
                        margin: '0 0 36px 0',
                        fontSize: '15px',
                        lineHeight: '1.6',
                        color: 'var(--text-secondary, #64748B)',
                        maxWidth: '580px',
                    }}
                >
                    You must be signed in to access this page. Your session may have expired or you are not authorized without logging in. Please sign in with your credentials to continue.
                </p>

                {/* Actions Container */}
                <div
                    style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '12px',
                        width: '100%',
                        flexWrap: 'wrap',
                    }}
                >
                    <button
                        type="button"
                        onClick={handleGoToLogin}
                        style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: '8px',
                            padding: '10px 24px',
                            height: '42px',
                            fontSize: '14px',
                            fontWeight: '600',
                            borderRadius: '8px',
                            border: 'none',
                            backgroundColor: '#2563EB',
                            color: '#FFFFFF',
                            cursor: 'pointer',
                            whiteSpace: 'nowrap',
                            transition: 'background-color 0.15s ease',
                            boxShadow: '0 1px 2px 0 rgba(0, 0, 0, 0.05)',
                        }}
                        onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = '#1D4ED8')}
                        onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = '#2563EB')}
                    >
                        <svg
                            width="16"
                            height="16"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2.2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                        >
                            <path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" />
                            <polyline points="10 17 15 12 10 7" />
                            <line x1="15" y1="12" x2="3" y2="12" />
                        </svg>
                        <span>Sign In to Your Account</span>
                    </button>
                </div>
            </div>
        </div>
    );
}
