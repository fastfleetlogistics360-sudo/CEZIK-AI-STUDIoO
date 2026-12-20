import { createClient } from 'npm:@supabase/supabase-js@2'
import { corsHeaders } from '../_shared/cors.ts'
import { getPayPalSubscription, PayPalClientError } from '../_shared/paypal.ts'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { ...corsHeaders, 'Content-Type': 'application/json' },
})

// A customer return is not proof of payment. This authenticated endpoint asks
// PayPal for the subscription state directly, while the signed webhook remains
// the authoritative background path for renewals and status changes.
Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405)

  const authorization = request.headers.get('Authorization')
  const url = Deno.env.get('SUPABASE_URL')
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!authorization || !url || !anonKey || !serviceRoleKey) return json({ error: 'Authentication required' }, 401)

  const auth = createClient(url, anonKey, { global: { headers: { Authorization: authorization } } })
  const { data: { user } } = await auth.auth.getUser()
  if (!user) return json({ error: 'Authentication required' }, 401)

  const admin = createClient(url, serviceRoleKey, { auth: { persistSession: false } })
  const { data: subscription, error: subscriptionError } = await admin.from('user_subscriptions')
    .select('id, provider_subscription_id, status')
    .eq('user_id', user.id).eq('provider', 'paypal')
    .in('status', ['approval_pending', 'active', 'past_due', 'suspended'])
    .order('created_at', { ascending: false }).limit(1).maybeSingle()
  if (subscriptionError || !subscription?.provider_subscription_id) {
    return json({ error: 'No Premium subscription is awaiting confirmation.' }, 404)
  }

  try {
    const paypalSubscription = await getPayPalSubscription(subscription.provider_subscription_id)
    const statusMap: Record<string, 'approval_pending' | 'active' | 'past_due' | 'suspended' | 'cancelled' | 'expired'> = {
      APPROVAL_PENDING: 'approval_pending', ACTIVE: 'active', SUSPENDED: 'suspended', CANCELLED: 'cancelled', EXPIRED: 'expired',
    }
    const status = statusMap[paypalSubscription.status] ?? 'past_due'
    const periodEnd = paypalSubscription.billing_info?.next_billing_time ?? null
    const { error: updateError } = await admin.from('user_subscriptions').update({
      status,
      current_period_end: periodEnd,
      provider_metadata: { paypal_status: paypalSubscription.status },
    }).eq('id', subscription.id)
    if (updateError) return json({ error: 'Could not update your Premium status.' }, 503)

    if (status === 'active') {
      const periodKey = paypalSubscription.billing_info?.next_billing_time
        ?? paypalSubscription.billing_info?.last_payment?.time
        ?? paypalSubscription.id
      const { error: allowanceError } = await admin.rpc('grant_subscription_allowance', {
        p_provider_subscription_id: subscription.provider_subscription_id,
        p_period_key: periodKey,
      })
      if (allowanceError) return json({ error: 'Premium is active, but its included credits could not be added yet.' }, 503)
    }
    return json({ status, currentPeriodEnd: periodEnd })
  } catch (error) {
    const message = error instanceof PayPalClientError ? error.message : 'PayPal could not confirm Premium.'
    return json({ error: message }, 503)
  }
})
