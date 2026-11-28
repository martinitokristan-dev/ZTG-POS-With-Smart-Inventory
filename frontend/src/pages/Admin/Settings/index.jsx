import React from 'react';
import useSettings from './hooks/useSettings';
import ProfileTab from './tabs/ProfileTab';
import GeneralTab from './tabs/GeneralTab';
import ProductsTab from './tabs/ProductsTab';
import LegalTab from './tabs/LegalTab';
import ActivityLogs from '../ActivityLogs/index.jsx';
import CategoryModal from './modals/CategoryModal';
import BrandModal from './modals/BrandModal';
import EmployeeModal from './modals/EmployeeModal';
import PasswordModal from './modals/PasswordModal';
import CheckerModal from './modals/CheckerModal';
import ConfirmSaveModal from './modals/ConfirmSaveModal';
import LoadingSpinner from '../../../shared/components/LoadingSpinner';
import SegmentedControl from '../../../shared/components/SegmentedControl';

export default function SettingsView() {
    const {
        loading, isProfileDirty, isSettingsDirty, notificationsCount,
        activeTab, setActiveTab, activeAccountSubTab, setActiveAccountSubTab,
        activeSubTab, setActiveSubTab, activeAlertsSubTab, setActiveAlertsSubTab,
        editingTab, handleStartEditTab, handleCancelEditTab,
        profileData, setProfileData, avatarUploading, avatarProgress, avatarRemoving, handleAvatarUpload, handleAvatarRemove,
        confirmingRemove, handleAvatarRemoveConfirmed, handleAvatarRemoveCancel,
        passwordData, setPasswordData, showPasswordModal, setShowPasswordModal, showPIN, setShowPIN,
        settings, handleSettingInputChange, handleToggleSetting, handleSaveBulkSettings,
        handleConfirmSaveBulkSettings, handleCancelSaveBulkSettings, showConfirmSaveModal,
        logoUrl, sidebarLogoUrl, logoUploading, logoProgress, logoRemoving, handleLogoUpload, handleLogoUploadWithCrop, handleLogoRemove,
        categories, showCategoryModal, setShowCategoryModal, selectedCategory, setSelectedCategory, categoryName, setCategoryName,
        categoryVariants, setCategoryVariants, categorySubmitting,
        newOptionValue, setNewOptionValue,
        variantTypes, handleAddVariantType, handleDeleteVariantType, handleRenameVariantType,
        uomList, newUomValue, setNewUomValue, editingUomIndex, setEditingUomIndex, editUomValue, setEditUomValue,
        handleAddUom, handleUpdateUom, handleDeleteUom,
        brands, showBrandModal, setShowBrandModal, selectedBrand, setSelectedBrand,
        brandName, setBrandName, brandDescription, setBrandDescription, brandStatus, setBrandStatus,
        brandSubmitting, handleBrandSubmit, handleDeleteBrand, openAddBrand, openEditBrand,
        alertRules, showRuleModal, setShowRuleModal, ruleForm, setRuleForm,
        employees, showEmployeeModal, setShowEmployeeModal, employeeForm, setEmployeeForm, selectedEmployee, setSelectedEmployee,
        employeeErrors, setEmployeeErrors,
        handleProfileSubmit, handlePasswordSubmit, handleCategorySubmit, handleDeleteCategory, handleAddVariantOption, handleUpdateVariantOption, handleDeleteVariantOption, getOptionsForType,
        handleRuleSubmit, handleToggleRule, handleDeleteRule,
        handleEmployeeSubmit, openEditEmployee, handleToggleEmployee, openAddEmployee, handleResendVerification,
        checkers, showCheckerModal, setShowCheckerModal, checkerForm, setCheckerForm, selectedChecker, setSelectedChecker, handleCheckerSubmit, openEditChecker, openAddChecker,
        profileSubmitting, passwordSubmitting, employeeSubmitting
    } = useSettings();

    const authUser = React.useMemo(() => {
        const stored = (sessionStorage.getItem('auth_user') ?? localStorage.getItem('auth_user'));
        return stored ? JSON.parse(stored) : null;
    }, []);

    const userRole = profileData?.role || authUser?.role;
    const isAdmin = userRole === 'Admin' || userRole === 'Administrator';

    // Non-admins only have My Account and Privacy and Terms.
    React.useEffect(() => {
        if (!isAdmin && activeTab !== 'account' && activeTab !== 'legal') {
            setActiveTab('account');
        }
    }, [isAdmin, activeTab, setActiveTab]);

    const primaryTabs = isAdmin
        ? [
            { value: 'account', label: 'My Account' },
            { value: 'general', label: 'General' },
            { value: 'products', label: 'Products Settings' },
            { value: 'legal', label: 'Privacy and Terms' },
        ]
        : [
            { value: 'account', label: 'My Account' },
            { value: 'legal', label: 'Privacy and Terms' },
        ];

    return (
        <>
            <div className="top-bar">
                <div>
                    <h1 id="settingsPageTitle" style={{ fontSize: '20px', marginBottom: '2px' }}>
                        {!isAdmin ? 'My Account' : 'System Settings'}
                    </h1>
                    <div id="settingsPageDesc" className="page-description" style={{ marginTop: 0, fontSize: '12px' }}>
                        {!isAdmin ? 'Manage your personal details, photo, and account security.' : 'Configure inventory thresholds, categories, account profile, alerts, and employee access.'}
                    </div>
                </div>
                <div className="top-bar-actions"></div>
            </div>

            <div className="content-body settings-page-body">
                {loading ? (
                    <LoadingSpinner text={!isAdmin ? 'Loading account...' : 'Loading settings...'} />
                ) : (
                    <div className="settings-tabs-wrap" style={{ paddingBottom: '60px' }}>
                        {/* Primary Navigation Tabs Header (every role sees My Account and Privacy and Terms) */}
                        <div style={{ marginBottom: 24 }}>
                            <SegmentedControl
                                semantics="tabs"
                                idPrefix="settings"
                                ariaLabel="Settings sections"
                                options={primaryTabs}
                                value={activeTab}
                                onChange={setActiveTab}
                            />
                        </div>

                        {/* Active Tab Panel */}
                        <div role="tabpanel" id={`settings-panel-${activeTab}`} aria-labelledby={`settings-tab-${activeTab}`}>
                            {/* TAB 1: MY ACCOUNT (UNIFIED VERTICAL SUB-TABS: PROFILE, INVENTORY ALERTS, TRANSACTION ALERTS, RESERVATION ALERTS, REPORTS, ACTIVITY LOGS) */}
                        <div className={`tab-content ${activeTab === 'account' ? 'active' : ''}`}>
                            {activeTab === 'account' && (
                                <>
                                    {!isAdmin ? (
                                        <ProfileTab
                                            profileData={profileData} setProfileData={setProfileData} handleProfileSubmit={handleProfileSubmit}
                                            setShowPasswordModal={setShowPasswordModal} showPIN={showPIN} setShowPIN={setShowPIN} isProfileDirty={isProfileDirty}
                                            handleAvatarUpload={handleAvatarUpload} handleAvatarRemove={handleAvatarRemove} avatarUploading={avatarUploading} avatarProgress={avatarProgress}
                                            avatarRemoving={avatarRemoving}
                                            confirmingRemove={confirmingRemove}
                                            handleAvatarRemoveConfirmed={handleAvatarRemoveConfirmed}
                                            handleAvatarRemoveCancel={handleAvatarRemoveCancel}
                                            isEditing={editingTab === 'profile'}
                                            onStartEdit={() => handleStartEditTab('profile')}
                                            onCancelEdit={() => handleCancelEditTab('profile')}
                                            profileSubmitting={profileSubmitting}
                                        />
                                    ) : (
                                        <div className="prod-tabs-layout">
                                            {/* Left Vertical Sidebar */}
                                            <div className="prod-vtab-sidebar">
                                                {[
                                                    {
                                                        id: 'profile',
                                                        icon: (
                                                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                                                <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/>
                                                                <circle cx="12" cy="7" r="4"/>
                                                            </svg>
                                                        ),
                                                        label: 'My Profile'
                                                    },
                                                    {
                                                        id: 'inventory',
                                                        icon: (
                                                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                                                <path d="M20 7H4a2 2 0 00-2 2v10a2 2 0 002 2h16a2 2 0 002-2V9a2 2 0 00-2-2z"/>
                                                                <path d="M16 3H8a2 2 0 00-2 2v2h12V5a2 2 0 00-2-2z"/>
                                                            </svg>
                                                        ),
                                                        label: 'Inventory Alerts'
                                                    },
                                                    {
                                                        id: 'transaction',
                                                        icon: (
                                                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                                                <path d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2"/>
                                                                <rect x="9" y="3" width="6" height="4" rx="1"/>
                                                            </svg>
                                                        ),
                                                        label: 'Transaction Alerts'
                                                    },
                                                    {
                                                        id: 'reservation',
                                                        icon: (
                                                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                                                <rect x="3" y="4" width="18" height="18" rx="2"/>
                                                                <path d="M16 2v4M8 2v4M3 10h18"/>
                                                            </svg>
                                                        ),
                                                        label: 'Reservation Alerts'
                                                    },
                                                    {
                                                        id: 'reports',
                                                        icon: (
                                                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                                                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
                                                                <polyline points="14 2 14 8 20 8"/>
                                                                <line x1="16" y1="13" x2="8" y2="13"/>
                                                                <line x1="16" y1="17" x2="8" y2="17"/>
                                                                <polyline points="10 9 9 9 8 9"/>
                                                            </svg>
                                                        ),
                                                        label: 'Reports Alert'
                                                    },
                                                    {
                                                        id: 'activity',
                                                        icon: (
                                                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                                                <polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/>
                                                            </svg>
                                                        ),
                                                        label: 'Activity Logs'
                                                    }
                                                ].map(tab => (
                                                    <button
                                                        key={tab.id}
                                                        type="button"
                                                        onClick={() => setActiveAccountSubTab(tab.id)}
                                                        className={`prod-vtab-btn ${activeAccountSubTab === tab.id ? 'active' : ''}`}
                                                    >
                                                        {tab.icon}
                                                        <span>{tab.label}</span>
                                                    </button>
                                                ))}
                                            </div>

                                            {/* Right Panel Content */}
                                            <div style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
                                                <div className="prod-panel-content" style={{ flex: 1, padding: activeAccountSubTab === 'profile' ? '0' : '24px 32px' }}>
                                                    {/* Sub-Panel 1: My Profile */}
                                                    {activeAccountSubTab === 'profile' && (
                                                        <ProfileTab
                                                            profileData={profileData} setProfileData={setProfileData} handleProfileSubmit={handleProfileSubmit}
                                                            setShowPasswordModal={setShowPasswordModal} showPIN={showPIN} setShowPIN={setShowPIN} isProfileDirty={isProfileDirty}
                                                            handleAvatarUpload={handleAvatarUpload} handleAvatarRemove={handleAvatarRemove} avatarUploading={avatarUploading} avatarProgress={avatarProgress}
                                                            avatarRemoving={avatarRemoving}
                                                            confirmingRemove={confirmingRemove}
                                                            handleAvatarRemoveConfirmed={handleAvatarRemoveConfirmed}
                                                            handleAvatarRemoveCancel={handleAvatarRemoveCancel}
                                                            isEditing={editingTab === 'profile'}
                                                            onStartEdit={() => handleStartEditTab('profile')}
                                                            onCancelEdit={() => handleCancelEditTab('profile')}
                                                            profileSubmitting={profileSubmitting}
                                                        />
                                                    )}

                                                    {/* Sub-Panel 2: Inventory Alerts */}
                                                    {activeAccountSubTab === 'inventory' && (
                                                        <div className="prod-vtab-panel active">
                                                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
                                                                <div style={{ width: '36px', height: '36px', borderRadius: '8px', background: 'var(--badge-blue-bg, #eff6ff)', border: '1px solid var(--badge-blue-border, transparent)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, color: 'var(--badge-blue-text, #2563eb)' }}>
                                                                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ width: '18px', height: '18px' }}><path d="M20 7H4a2 2 0 00-2 2v10a2 2 0 002 2h16a2 2 0 002-2V9a2 2 0 00-2-2z"/><path d="M16 3H8a2 2 0 00-2 2v2h12V5a2 2 0 00-2-2z"/></svg>
                                                                </div>
                                                                <div>
                                                                    <h4 style={{ fontSize: '14px', fontWeight: '700', color: 'var(--text-primary)', margin: '0 0 2px' }}>Inventory Alerts</h4>
                                                                    <p style={{ fontSize: '12px', color: 'var(--text-secondary)', margin: 0 }}>Get notified about stock levels, damaged goods, and dashboard visibility.</p>
                                                                </div>
                                                            </div>

                                                            <div className="checkbox-group" style={{ display: 'flex', flexDirection: 'column', gap: 0 }}>
                                                                <label className="toggle-row" style={{ display: 'flex', alignItems: 'center', cursor: 'pointer', padding: '12px 0', borderBottom: '1px solid var(--border)' }}>
                                                                    <span className="toggle-label" style={{ flex: 1, fontSize: '13px', fontWeight: 500, color: 'var(--text-primary)' }}>Send alerts for low stock items</span>
                                                                    <input type="checkbox" checked={settings.send_low_stock_alerts === 'true'} onChange={() => handleToggleSetting('send_low_stock_alerts')} />
                                                                </label>
                                                                <label className="toggle-row" style={{ display: 'flex', alignItems: 'center', cursor: 'pointer', padding: '12px 0', borderBottom: '1px solid var(--border)' }}>
                                                                    <span className="toggle-label" style={{ flex: 1, fontSize: '13px', fontWeight: 500, color: 'var(--text-primary)' }}>Send alerts for out-of-stock items</span>
                                                                    <input type="checkbox" checked={settings.send_oos_alerts === 'true'} onChange={() => handleToggleSetting('send_oos_alerts')} />
                                                                </label>
                                                                <label className="toggle-row" style={{ display: 'flex', alignItems: 'center', cursor: 'pointer', padding: '12px 0', borderBottom: '1px solid var(--border)' }}>
                                                                    <span className="toggle-label" style={{ flex: 1, fontSize: '13px', fontWeight: 500, color: 'var(--text-primary)' }}>Send alerts for dead stock (no sales in 90+ days)</span>
                                                                    <input type="checkbox" checked={settings.send_dead_stock_alerts === 'true'} onChange={() => handleToggleSetting('send_dead_stock_alerts')} />
                                                                </label>
                                                                <label className="toggle-row" style={{ display: 'flex', alignItems: 'center', cursor: 'pointer', padding: '12px 0', borderBottom: '1px solid var(--border)' }}>
                                                                    <span className="toggle-label" style={{ flex: 1, fontSize: '13px', fontWeight: 500, color: 'var(--text-primary)' }}>Send alerts when damaged items are recorded</span>
                                                                    <input type="checkbox" checked={settings.send_damaged_alerts === 'true'} onChange={() => handleToggleSetting('send_damaged_alerts')} />
                                                                </label>
                                                                <label className="toggle-row" style={{ display: 'flex', alignItems: 'center', cursor: 'pointer', padding: '12px 0' }}>
                                                                    <span className="toggle-label" style={{ flex: 1, fontSize: '13px', fontWeight: 500, color: 'var(--text-primary)' }}>Show inventory alerts on admin dashboard</span>
                                                                    <input type="checkbox" checked={settings.show_alerts_on_dashboard === 'true'} onChange={() => handleToggleSetting('show_alerts_on_dashboard')} />
                                                                </label>
                                                            </div>
                                                        </div>
                                                    )}

                                                    {/* Sub-Panel 3: Transaction Alerts */}
                                                    {activeAccountSubTab === 'transaction' && (
                                                        <div className="prod-vtab-panel active">
                                                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
                                                                <div style={{ width: '36px', height: '36px', borderRadius: '8px', background: 'var(--badge-amber-bg, #fef3c7)', border: '1px solid var(--badge-amber-border, transparent)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, color: 'var(--badge-amber-text, #b45309)' }}>
                                                                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ width: '18px', height: '18px' }}><path d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2"/><rect x="9" y="3" width="6" height="4" rx="1"/></svg>
                                                                </div>
                                                                <div>
                                                                    <h4 style={{ fontSize: '14px', fontWeight: '700', color: 'var(--text-primary)', margin: '0 0 2px' }}>Transaction Alerts</h4>
                                                                    <p style={{ fontSize: '12px', color: 'var(--text-secondary)', margin: 0 }}>Notifications for purchase orders, refunds, and large sales events.</p>
                                                                </div>
                                                            </div>
                                                            <div style={{ height: '1px', background: 'var(--border)', margin: '16px 0' }}></div>

                                                            <div className="checkbox-group" style={{ display: 'flex', flexDirection: 'column', gap: 0 }}>
                                                                <label className="toggle-row" style={{ display: 'flex', alignItems: 'center', cursor: 'pointer', padding: '12px 0', borderBottom: '1px solid var(--border)' }}>
                                                                    <span className="toggle-label" style={{ flex: 1, fontSize: '13px', fontWeight: 500, color: 'var(--text-primary)' }}>Send alerts when refunds are processed</span>
                                                                    <input type="checkbox" checked={settings.send_refund_alerts === 'true'} onChange={() => handleToggleSetting('send_refund_alerts')} />
                                                                </label>
                                                                <label className="toggle-row" style={{ display: 'flex', alignItems: 'center', cursor: 'pointer', padding: '12px 0', borderBottom: '1px solid var(--border)' }}>
                                                                    <span className="toggle-label" style={{ flex: 1, fontSize: '13px', fontWeight: 500, color: 'var(--text-primary)' }}>Send alerts when returns are processed</span>
                                                                    <input type="checkbox" checked={settings.send_return_alerts === 'true'} onChange={() => handleToggleSetting('send_return_alerts')} />
                                                                </label>
                                                                <label className="toggle-row" style={{ display: 'flex', alignItems: 'center', cursor: 'pointer', padding: '12px 0' }}>
                                                                    <span className="toggle-label" style={{ flex: 1, fontSize: '13px', fontWeight: 500, color: 'var(--text-primary)' }}>Send alerts when transactions are voided</span>
                                                                    <input type="checkbox" checked={settings.send_void_transaction_alerts === 'true'} onChange={() => handleToggleSetting('send_void_transaction_alerts')} />
                                                                </label>
                                                            </div>
                                                        </div>
                                                    )}

                                                    {/* Sub-Panel 4: Reservation Alerts */}
                                                    {activeAccountSubTab === 'reservation' && (
                                                        <div className="prod-vtab-panel active">
                                                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
                                                                <div style={{ width: '36px', height: '36px', borderRadius: '8px', background: 'var(--badge-purple-bg, #f3e8ff)', border: '1px solid var(--badge-purple-border, transparent)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, color: 'var(--badge-purple-text, #7c3aed)' }}>
                                                                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ width: '18px', height: '18px' }}><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>
                                                                </div>
                                                                <div>
                                                                    <h4 style={{ fontSize: '14px', fontWeight: '700', color: 'var(--text-primary)', margin: '0 0 2px' }}>Reservation Alerts</h4>
                                                                    <p style={{ fontSize: '12px', color: 'var(--text-secondary)', margin: 0 }}>Stay informed about upcoming and expired reservations.</p>
                                                                </div>
                                                            </div>
                                                            <div style={{ height: '1px', background: 'var(--border)', margin: '16px 0' }}></div>

                                                            <div className="checkbox-group" style={{ display: 'flex', flexDirection: 'column', gap: 0 }}>
                                                                <label className="toggle-row" style={{ display: 'flex', alignItems: 'center', cursor: 'pointer', padding: '12px 0', borderBottom: '1px solid var(--border)' }}>
                                                                    <span className="toggle-label" style={{ flex: 1, fontSize: '13px', fontWeight: 500, color: 'var(--text-primary)' }}>Send alerts for reservations expiring soon (24 hours before)</span>
                                                                    <input type="checkbox" checked={settings.send_reservation_expiring_alerts === 'true'} onChange={() => handleToggleSetting('send_reservation_expiring_alerts')} />
                                                                </label>
                                                                <label className="toggle-row" style={{ display: 'flex', alignItems: 'center', cursor: 'pointer', padding: '12px 0' }}>
                                                                    <span className="toggle-label" style={{ flex: 1, fontSize: '13px', fontWeight: 500, color: 'var(--text-primary)' }}>Send alerts when reservations expire</span>
                                                                    <input type="checkbox" checked={settings.send_reservation_expired_alerts === 'true'} onChange={() => handleToggleSetting('send_reservation_expired_alerts')} />
                                                                </label>
                                                            </div>
                                                        </div>
                                                    )}

                                                    {/* Sub-Panel 5: Reports */}
                                                    {activeAccountSubTab === 'reports' && (
                                                        <div className="prod-vtab-panel active">
                                                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
                                                                <div style={{ width: '36px', height: '36px', borderRadius: '8px', background: 'var(--badge-green-bg, #dcfce7)', border: '1px solid var(--badge-green-border, transparent)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, color: 'var(--badge-green-text, #16a34a)' }}>
                                                                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ width: '18px', height: '18px' }}><rect x="2" y="4" width="20" height="16" rx="2"/><path d="M22 6l-10 7L2 6"/></svg>
                                                                </div>
                                                                <div>
                                                                    <h4 style={{ fontSize: '14px', fontWeight: '700', color: 'var(--text-primary)', margin: '0 0 2px' }}>Reports Alert</h4>
                                                                    <p style={{ fontSize: '12px', color: 'var(--text-secondary)', margin: 0 }}>Configure automated report reminders.</p>
                                                                </div>
                                                            </div>
                                                            <div style={{ height: '1px', background: 'var(--border)', margin: '16px 0' }}></div>

                                                            <div className="checkbox-group" style={{ display: 'flex', flexDirection: 'column', gap: 0 }}>
                                                                <label className="toggle-row" style={{ display: 'flex', alignItems: 'center', cursor: 'pointer', padding: '12px 0' }}>
                                                                    <span className="toggle-label" style={{ flex: 1, fontSize: '13px', fontWeight: 500, color: 'var(--text-primary)' }}>Remind admin to report the daily sales at 4:30 PM and 5:00 PM (Mon-Sat)</span>
                                                                    <input type="checkbox" checked={settings.remind_daily_sales_report === 'true'} onChange={() => handleToggleSetting('remind_daily_sales_report')} />
                                                                </label>
                                                            </div>
                                                        </div>
                                                    )}

                                                    {/* Sub-Panel 6: Activity Logs */}
                                                    {activeAccountSubTab === 'activity' && (
                                                        <div className="prod-vtab-panel active" style={{ padding: '0' }}>
                                                            <ActivityLogs />
                                                        </div>
                                                    )}
                                                </div>
                                            </div>
                                        </div>
                                    )}
                                </>
                            )}
                        </div>

                        {isAdmin && (
                            <>
                                {/* TAB 2: GENERAL */}
                                <div className={`tab-content ${activeTab === 'general' ? 'active' : ''}`}>
                                    {activeTab === 'general' && (
                                        <GeneralTab 
                                            settings={settings}
                                            handleSettingInputChange={handleSettingInputChange}
                                            handleToggleSetting={handleToggleSetting}
                                            handleSaveBulkSettings={handleSaveBulkSettings}
                                            logoUrl={logoUrl}
                                            sidebarLogoUrl={sidebarLogoUrl}
                                            logoUploading={logoUploading}
                                            logoProgress={logoProgress}
                                            logoRemoving={logoRemoving}
                                            handleLogoUpload={handleLogoUpload}
                                            handleLogoUploadWithCrop={handleLogoUploadWithCrop}
                                            handleLogoRemove={handleLogoRemove}
                                            isEditing={editingTab === 'general'}
                                            onStartEdit={() => handleStartEditTab('general')}
                                            onCancelEdit={() => handleCancelEditTab('general')}
                                        />
                                    )}
                                </div>

                                {/* TAB 3: PRODUCTS SETTINGS */}
                                <div className={`tab-content ${activeTab === 'products' ? 'active' : ''}`}>
                                    {activeTab === 'products' && (
                                        <ProductsTab 
                                            settings={settings}
                                            handleToggleSetting={handleToggleSetting}
                                            handleSettingInputChange={handleSettingInputChange}
                                            handleSaveBulkSettings={handleSaveBulkSettings}
                                            activeSubTab={activeSubTab}
                                            setActiveSubTab={setActiveSubTab}
                                            activeAlertsSubTab={activeAlertsSubTab}
                                            setActiveAlertsSubTab={setActiveAlertsSubTab}
                                            categories={categories}
                                            showCategoryModal={showCategoryModal}
                                            setShowCategoryModal={setShowCategoryModal}
                                            selectedCategory={selectedCategory}
                                            setSelectedCategory={setSelectedCategory}
                                            categoryName={categoryName}
                                            setCategoryName={setCategoryName}
                                            categoryVariants={categoryVariants}
                                            setCategoryVariants={setCategoryVariants}
                                            handleDeleteCategory={handleDeleteCategory}
                                            handleAddVariantOption={handleAddVariantOption}
                                            handleUpdateVariantOption={handleUpdateVariantOption}
                                            handleDeleteVariantOption={handleDeleteVariantOption}
                                            getOptionsForType={getOptionsForType}
                                            variantTypes={variantTypes}
                                            handleAddVariantType={handleAddVariantType}
                                            handleDeleteVariantType={handleDeleteVariantType}
                                            handleRenameVariantType={handleRenameVariantType}
                                            newOptionValue={newOptionValue}
                                            setNewOptionValue={setNewOptionValue}
                                            uomList={uomList}
                                            newUomValue={newUomValue}
                                            setNewUomValue={setNewUomValue}
                                            handleAddUom={handleAddUom}
                                            handleUpdateUom={handleUpdateUom}
                                            handleDeleteUom={handleDeleteUom}
                                            brands={brands}
                                            openAddBrand={openAddBrand}
                                            openEditBrand={openEditBrand}
                                            handleDeleteBrand={handleDeleteBrand}
                                            alertRules={alertRules}
                                            showRuleModal={showRuleModal}
                                            setShowRuleModal={setShowRuleModal}
                                            ruleForm={ruleForm}
                                            setRuleForm={setRuleForm}
                                            handleRuleSubmit={handleRuleSubmit}
                                            handleToggleRule={handleToggleRule}
                                            handleDeleteRule={handleDeleteRule}
                                            isEditing={editingTab === 'products'}
                                            onStartEdit={() => handleStartEditTab('products')}
                                            onCancelEdit={() => handleCancelEditTab('products')}
                                        />
                                    )}
                                </div>




                            </>
                        )}

                        {/* PRIVACY AND TERMS (every role, read-only) */}
                        <div className={`tab-content ${activeTab === 'legal' ? 'active' : ''}`}>
                            {activeTab === 'legal' && <LegalTab />}
                        </div>
                    </div>
                    </div>
                )}
            </div>

            {/* MODALS */}
            <CategoryModal
                isOpen={showCategoryModal}
                onClose={() => setShowCategoryModal(false)}
                categoryName={categoryName}
                setCategoryName={setCategoryName}
                onSubmit={handleCategorySubmit}
                selectedCategory={selectedCategory}
                submitting={categorySubmitting}
                categoryVariants={categoryVariants}
                setCategoryVariants={setCategoryVariants}
                getOptionsForType={getOptionsForType}
                variantTypes={variantTypes}
            />

            <BrandModal
                isOpen={showBrandModal}
                onClose={() => setShowBrandModal(false)}
                brandName={brandName}
                setBrandName={setBrandName}
                brandDescription={brandDescription}
                setBrandDescription={setBrandDescription}
                brandStatus={brandStatus}
                setBrandStatus={setBrandStatus}
                onSubmit={handleBrandSubmit}
                selectedBrand={selectedBrand}
                submitting={brandSubmitting}
            />

            <EmployeeModal
                isOpen={showEmployeeModal}
                onClose={() => setShowEmployeeModal(false)}
                employeeForm={employeeForm}
                setEmployeeForm={setEmployeeForm}
                onSubmit={handleEmployeeSubmit}
                selectedEmployee={selectedEmployee}
                submitting={employeeSubmitting}
                employeeErrors={employeeErrors}
                setEmployeeErrors={setEmployeeErrors}
            />

            <PasswordModal
                isOpen={showPasswordModal}
                onClose={() => setShowPasswordModal(false)}
                passwordData={passwordData}
                setPasswordData={setPasswordData}
                onSubmit={handlePasswordSubmit}
                submitting={passwordSubmitting}
            />

            <CheckerModal
                isOpen={showCheckerModal}
                onClose={() => setShowCheckerModal(false)}
                checkerForm={checkerForm}
                setCheckerForm={setCheckerForm}
                onSubmit={handleCheckerSubmit}
                selectedChecker={selectedChecker}
            />

            <ConfirmSaveModal
                isOpen={showConfirmSaveModal}
                onConfirm={handleConfirmSaveBulkSettings}
                onCancel={handleCancelSaveBulkSettings}
            />
        </>
    );
}
