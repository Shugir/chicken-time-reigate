import { redirect } from 'next/navigation'

// /driver is the shorthand every driver types and every manager writes down. Without this
// page it was a 404 even though the board lives at /driver/dashboard. The proxy already
// requires a session for anything under /driver, so this only redirects signed-in users.
export default function DriverIndexPage() {
  redirect('/driver/dashboard')
}
