import type { Metadata } from 'next'
import { VoucherWallet } from '@/components/vouchers/VoucherWallet'

export const metadata: Metadata = { title: 'My vouchers', robots: { index: false } }

export default function VouchersPage() {
  return <VoucherWallet />
}
