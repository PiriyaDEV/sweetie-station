import { randomUUID } from 'node:crypto'
import { getDatabasePool } from './database.mjs'

// Stores one inbound customer message in the unified inbox. Duplicate webhook deliveries are ignored.
export async function recordInboundMessage({ channel, externalConversationId, customerId, customerName = '', avatarUrl = '', externalMessageId, body = '', attachments = [], at = Date.now() }) {
  const db = getDatabasePool()
  const conversation = await db.query(
    `INSERT INTO social_conversations (id,channel,external_conversation_id,external_customer_id,customer_name,customer_avatar_url,state,last_message_at,created_at,updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,'open',$7,$7,$7)
     ON CONFLICT (channel,external_conversation_id) DO UPDATE SET
       customer_name=CASE WHEN EXCLUDED.customer_name<>'' THEN EXCLUDED.customer_name ELSE social_conversations.customer_name END,
       customer_avatar_url=CASE WHEN EXCLUDED.customer_avatar_url<>'' THEN EXCLUDED.customer_avatar_url ELSE social_conversations.customer_avatar_url END,
       last_message_at=GREATEST(social_conversations.last_message_at,EXCLUDED.last_message_at),
       state=CASE WHEN social_conversations.state='closed' THEN 'open' ELSE social_conversations.state END,
       updated_at=EXCLUDED.updated_at
     RETURNING id`,
    [randomUUID(), channel, externalConversationId, customerId, customerName, avatarUrl, at],
  )
  const conversationId = conversation.rows[0].id
  const inserted = await db.query(
    `INSERT INTO social_messages (id,conversation_id,external_message_id,direction,body,attachments,delivery_state,created_at)
     VALUES ($1,$2,$3,'inbound',$4,$5::jsonb,'received',$6) ON CONFLICT DO NOTHING RETURNING id`,
    [randomUUID(), conversationId, String(externalMessageId || ''), String(body).slice(0, 5000), JSON.stringify(attachments), at],
  )
  if (inserted.rows.length) await db.query('UPDATE social_conversations SET unread_count=unread_count+1 WHERE id=$1', [conversationId])
  return conversationId
}
