import AdminRootGuard from '@/components/admin/admin-root-guard'
import MenuManager from '@/components/admin/menu-manager'

// Guarded here, not in the layout, which wraps every other admin page as well.
export default function AdminPage() {
  return <AdminRootGuard><MenuManager /></AdminRootGuard>
}
