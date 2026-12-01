import type { Metadata } from 'next';
import AdminShell from '../../components/admin/AdminShell';
import Toaster from '../../components/Toast';
import './admin.css';

export const metadata: Metadata = {
  title: 'Bloomingdew Admin',
};

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <AdminShell>{children}</AdminShell>
      {/* .adm-toasts lifts the toasts clear of the phone tab bar. */}
      <div className="adm adm-toasts" style={{ minHeight: 0, background: 'none' }}>
        <Toaster />
      </div>
    </>
  );
}
