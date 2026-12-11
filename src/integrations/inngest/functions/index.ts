import { bookingTriageDigest } from "./booking-triage-digest";
import { onInboxOutboundRequested } from "./inbox-outbound";
import { onAgentBriefSubmitted } from "./on-agent-brief-submitted";
import { onAgentMessageReceived } from "./on-agent-message-received";
import { onBlogPostPublished } from "./on-blog-post-published";
import { onBookingCancelled } from "./on-booking-cancelled";
import { onBookingConfirmed } from "./on-booking-confirmed";
import { onBookingMeetingRequested } from "./on-booking-meeting-requested";
import { onBookingRequested } from "./on-booking-requested";
import { onCaseStudyPublished } from "./on-case-study-published";
import { onLeadConsultationBooked } from "./on-lead-consultation-booked";
import { onLeadCustomTimeRequested } from "./on-lead-custom-time-requested";
import { onLeadDemoScheduled } from "./on-lead-demo-scheduled";
import { onLeadStatusChanged } from "./on-lead-status-changed";
import { onLeadSubmitted } from "./on-lead-submitted";
import { onMeetingsWebhook } from "./on-meetings-webhook";
import { onMetaWebhookStored } from "./on-meta-webhook-stored";
import { onSubscriberCreated } from "./on-subscriber-created";
import { onUserEmailVerified } from "./on-user-email-verified";
import { opsSilenceAlert } from "./ops-silence-alert";

export const functions = [
  onLeadSubmitted,
  onSubscriberCreated,
  onCaseStudyPublished,
  onBlogPostPublished,
  onUserEmailVerified,
  onLeadStatusChanged,
  onBookingConfirmed,
  onBookingRequested,
  onBookingCancelled,
  bookingTriageDigest,
  onLeadDemoScheduled,
  onLeadCustomTimeRequested,
  onLeadConsultationBooked,
  onMeetingsWebhook,
  onBookingMeetingRequested,
  onMetaWebhookStored,
  onInboxOutboundRequested,
  onAgentMessageReceived,
  onAgentBriefSubmitted,
  opsSilenceAlert,
];
