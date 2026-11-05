import React from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Home, FileText, Lock, ArrowLeft } from 'lucide-react';

export const NotFoundPage: React.FC = () => {
  return (
    <div className="min-h-[65vh] flex items-center justify-center px-4 py-16">
      <div className="max-w-xl w-full text-center">
        {/* Error Symbol */}
        <div className="inline-flex items-center justify-center w-20 h-20 rounded-2xl bg-amber-50 border border-amber-200 text-amber-600 mb-6 shadow-sm">
          <AlertTriangle className="w-10 h-10" />
        </div>

        {/* Status Code & Heading */}
        <div className="inline-block px-3 py-1 bg-slate-100 border border-slate-200 text-slate-700 text-xs font-mono font-bold uppercase rounded-full mb-3">
          HTTP 404 · Resource Not Found
        </div>
        <h1 className="text-3xl sm:text-4xl font-extrabold text-slate-900 tracking-tight mb-3">
          Page Not Found
        </h1>
        <p className="text-sm sm:text-base text-slate-600 mb-8 leading-relaxed max-w-md mx-auto">
          The requested URL was not found on this platform. It may have been disabled, moved, or never existed.
        </p>

        {/* Action Buttons */}
        <div className="flex flex-col sm:flex-row items-center justify-center gap-3 mb-10">
          <Link
            to="/"
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-emerald-800 hover:bg-emerald-900 text-white rounded-lg text-sm font-semibold transition-colors shadow-2xs"
          >
            <Home className="w-4 h-4" />
            <span>Public Dashboard</span>
          </Link>
          <Link
            to="/methodology"
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 rounded-lg text-sm font-semibold transition-colors shadow-2xs"
          >
            <FileText className="w-4 h-4 text-slate-500" />
            <span>Methodology</span>
          </Link>
          <Link
            to="/management-login"
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg text-sm font-semibold transition-colors"
          >
            <Lock className="w-4 h-4 text-slate-600" />
            <span>Staff Portal</span>
          </Link>
        </div>

        {/* Security / Advisory Notice */}
        <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 text-left text-xs text-slate-500">
          <div className="flex items-start gap-2.5">
            <ArrowLeft className="w-4 h-4 text-slate-400 mt-0.5 shrink-0" />
            <div>
              <p className="font-semibold text-slate-700">Looking for administrative controls?</p>
              <p className="mt-0.5 text-slate-500">
                Administrative and coordination functions are restricted to authenticated, role-verified NERAMP officials via accredited access points.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
export default NotFoundPage;
