import React from 'react';
import Navbar from './Navbar';

const Layout = ({ children, onLogout }) => {
    return (
        <div className="min-h-screen bg-slate-950 text-slate-100 font-sans selection:bg-blue-500 selection:text-white">
            <div className="fixed inset-0 z-[-1] bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-slate-900 via-slate-950 to-slate-950 pointer-events-none" />

            <Navbar onLogout={onLogout} />

            <main className="w-full px-6 py-8 fade-in">
                {children}
            </main>
        </div>
    );
};

export default Layout;
