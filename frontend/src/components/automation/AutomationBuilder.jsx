import { useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  Check,
  ChevronUp,
  ClipboardList,
  Gift,
  Crown,
  Eye,
  Image,
  Instagram,
  Languages,
  Link2,
  MessageCircle,
  Pencil,
  Plus,
  RotateCcw,
  ShieldCheck,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import { useUpgrade } from "../subscription/UpgradeContext";
import PostSelector from "./PostSelector";
import RetriggerStatus from "./RetriggerStatus";
import api from "../../api/api";
import { useSubscription } from "../../hooks/useSubscription";

const REPLY_SEPARATOR = "\n---\n";
const DEFAULT_KEYWORDS = [];
const DEFAULT_REPLIES = ["Sent check the DM"];
const DEFAULT_OPENING =
  "Hey {{first_name}} 👋\nThanks for commenting!\nPlease tap the button below to get the details.";
const DEFAULT_SUCCESS = "Here is the resource";
const DEFAULT_NOT_FOLLOWING =
  "Oops! It looks like you’re not following us yet 👀\n\nThis resource is available only to our followers.\n\nPlease visit our profile, follow us, and then tap ‘I’m Following’ below.";
const DEFAULT_STILL_NOT_FOLLOWING =
  "It still looks like you haven’t followed yet 😊\nPlease follow the profile first, then tap ‘I’m Following’ again.";
const TRIGGER_OPTIONS = [
  {
    value: "comment",
    title: "User comments on your post or reel",
    description: "Reply publicly, then send the DM flow.",
    icon: "instagram",
    available: true,
  },
  {
    value: "dm",
    title: "User DMs to you",
    description: "Start a flow from inbound Instagram DMs.",
    icon: "message",
    available: true,
  },
  {
    value: "live",
    title: "User comments on your LIVE",
    description: "Run automations during live sessions.",
    icon: "instagram",
    available: false,
  },
  {
    value: "story",
    title: "User replies to your stories",
    description: "Start a flow when someone replies to any of your stories.",
    icon: "instagram",
    available: true,
  },
];

// The builder's trigger names and the values the API stores.
const TRIGGER_TO_API = { comment: "comment", dm: "dm_keyword", story: "story_reply" };
const TRIGGER_FROM_API = { comment: "comment", dm_keyword: "dm", story_reply: "story" };
const TRIGGER_SUBJECT = { comment: "comment", dm: "DM", story: "story reply" };

export default function AutomationBuilder({
  user,
  posts = [],
  initialAutomation = null,
  onSaved,
  onCancel,
}) {
  const editing = Boolean(initialAutomation?.id);
  const nameInputRef = useRef(null);
  const retriggerInFlight = useRef(false);
  const [automationName, setAutomationName] = useState(
    initialAutomation?.name || "Untitled automation"
  );
  const [triggerType, setTriggerType] = useState(
    initialAutomation
      ? TRIGGER_FROM_API[initialAutomation.trigger_type] || "comment"
      : null
  );
  const [triggerMatchType, setTriggerMatchType] = useState(
    initialAutomation?.trigger_match_type === "contains" ? "contains" : "exact"
  );
  const [retriggering, setRetriggering] = useState(false);
  const [retriggerResult, setRetriggerResult] = useState(null);
  const [retriggerNoticeKey, setRetriggerNoticeKey] = useState(0);
  const isActive = initialAutomation?.is_active !== false;
  const [selectedPost, setSelectedPost] = useState(
    initialAutomation?.media_id || ""
  );
  const [keywords, setKeywords] = useState(() =>
    splitKeywords(initialAutomation?.trigger_value)
  );
  const [anyKeyword, setAnyKeyword] = useState(
    initialAutomation?.trigger_value === "*"
  );
  const [commentReplies, setCommentReplies] = useState(() =>
    splitReplies(initialAutomation?.public_reply)
  );
  const [openingEnabled, setOpeningEnabled] = useState(
    initialAutomation?.opening_dm_enabled !== false
  );
  const toggleOpeningEnabled = () => {
    setOpeningEnabled((current) => {
      const next = !current;
      if (!next) {
        setFollowRequired(false);
      }
      return next;
    });
  };
  const [openingMessage, setOpeningMessage] = useState(
    initialAutomation?.opening_dm_message || DEFAULT_OPENING
  );
  const [openingButtonText, setOpeningButtonText] = useState(
    initialAutomation?.opening_dm_button_text || "Get Details"
  );
  const [successMessage, setSuccessMessage] = useState(
    initialAutomation?.success_message || DEFAULT_SUCCESS
  );
  const initialResourceButtons = Array.isArray(initialAutomation?.resource_buttons)
    ? initialAutomation.resource_buttons
    : initialAutomation?.resource_url
      ? [{
          label: initialAutomation.resource_button_label || "Open Details",
          url: initialAutomation.resource_url,
        }]
      : [{ label: "Open Details", url: "" }];
  const [resourceType, setResourceType] = useState(
    initialAutomation?.resource_type === "text" ? "text" : "link"
  );
  const [resourceButtons, setResourceButtons] = useState(initialResourceButtons);
  const [followRequired, setFollowRequired] = useState(
    initialAutomation?.opening_dm_enabled === false
      ? false
      : initialAutomation?.follow_required ?? true
  );
  const [notFollowingMessage, setNotFollowingMessage] = useState(
    initialAutomation?.not_following_message || DEFAULT_NOT_FOLLOWING
  );
  const [visitProfileButtonText, setVisitProfileButtonText] = useState(
    initialAutomation?.visit_profile_button_text || "Visit Profile"
  );
  const [confirmFollowButtonText, setConfirmFollowButtonText] = useState(
    initialAutomation?.confirm_follow_button_text || "I’m Following ✓"
  );
  const [stillNotFollowingMessage, setStillNotFollowingMessage] = useState(
    initialAutomation?.still_not_following_message ||
      DEFAULT_STILL_NOT_FOLLOWING
  );
  const [leadCapture, setLeadCapture] = useState(() => ({
    enabled: initialAutomation?.lead_capture?.enabled === true,
    fields: initialAutomation?.lead_capture?.fields?.length ? initialAutomation.lead_capture.fields : ["name", "email"],
    intro: initialAutomation?.lead_capture?.intro ?? "Before I send it, a couple of quick questions 🙂",
    questions: initialAutomation?.lead_capture?.questions || {},
  }));
  const [saveError, setSaveError] = useState("");
  const { openUpgrade } = useUpgrade();
  const { isPro, loading: planLoading } = useSubscription(user);
  const [saving, setSaving] = useState(false);
  const [modal, setModal] = useState(null);

  const selectedPostData = useMemo(
    () => posts.find((post) => post.id === selectedPost),
    [posts, selectedPost]
  );

  const triggerValue = anyKeyword ? "*" : keywords.join(",");
  const validCommentReplies = commentReplies.filter((reply) => reply.trim());
  const publicReply = validCommentReplies.join(REPLY_SEPARATOR);
  const linkButtonsComplete =
    resourceType === "text" ||
    (resourceButtons.length > 0 &&
      resourceButtons.every(
        (button) => button.label.trim() && button.url.trim()
      ));
  const messageTrigger = triggerType === "dm" || triggerType === "story";
  const canSave =
    automationName.trim() &&
    triggerType &&
    triggerValue &&
    successMessage.trim() &&
    linkButtonsComplete &&
    (messageTrigger || (selectedPost && publicReply.trim()));
  const payload = {
    name: automationName.trim(),
    user_id: user?.id,
    user_email: user?.email,
    media_id: triggerType === "comment" ? selectedPost : null,
    trigger_type: TRIGGER_TO_API[triggerType] || "comment",
    // Comment automations no longer listen to story replies; that has its own trigger.
    story_reply_enabled: false,
    story_reply_match: "any",
    trigger_match_type: triggerMatchType,
    trigger_value: triggerValue,
    retrigger_enabled: false,
    message: [
      triggerType === "comment" && openingEnabled ? openingMessage : "",
      successMessage,
      ...(resourceType === "link"
        ? resourceButtons.map((button) => button.url)
        : []),
    ].filter(Boolean).join("\n\n"),
    public_reply: triggerType === "comment" ? publicReply : "",
    opening_dm_enabled: triggerType === "comment" && openingEnabled,
    opening_dm_message:
      triggerType === "comment" && openingEnabled ? openingMessage : "",
    opening_dm_button_text: openingButtonText,
    // With Collect leads on, the questions replace the follow gate.
    follow_required: triggerType === "comment" && followRequired && !leadCapture.enabled,
    not_following_message: notFollowingMessage,
    visit_profile_button_text: visitProfileButtonText,
    confirm_follow_button_text: confirmFollowButtonText,
    still_not_following_message: stillNotFollowingMessage,
    success_message: successMessage,
    resource_type: resourceType,
    resource_url: resourceType === "link" ? resourceButtons[0]?.url || "" : "",
    resource_button_label:
      resourceType === "link" ? resourceButtons[0]?.label || "Open Details" : "",
    resource_buttons: resourceType === "link" ? resourceButtons : [],
    lead_capture: { ...leadCapture, enabled: leadCapture.enabled && leadCapture.fields.length > 0 },
    is_active: editing ? isActive : true,
  };

  // First missing piece, in the order the steps appear on screen.
  const missingForSave = [
    [!triggerType, "Choose a trigger type."],
    [triggerType === "comment" && !selectedPost, "Select a post or reel."],
    [!triggerValue, `Add at least one ${TRIGGER_SUBJECT[triggerType] || "comment"} keyword.`],
    [triggerType === "comment" && !publicReply.trim(), "Add at least one public reply."],
    [!successMessage.trim(), "Add response message text."],
    [!linkButtonsComplete, "Add a label and URL for every link button."],
    [!automationName.trim(), "Add a name for this automation."],
  ].find(([missing]) => missing)?.[1] || "";

  const saveAutomation = async () => {
    setSaveError("");
    if (!canSave) {
      setSaveError(
        !successMessage.trim()
          ? "Add response message text."
          : !linkButtonsComplete
            ? "Add a label and URL for every link button."
            : !triggerType
              ? "Choose a trigger type."
              : messageTrigger
              ? `Add a name and at least one ${TRIGGER_SUBJECT[triggerType]} keyword.`
              : "Add a name, select a post, add a keyword, and add at least one comment reply."
      );
      return;
    }

    try {
      setSaving(true);
      if (editing) {
        await api.patch(`/automation/${initialAutomation.id}`, payload);
      } else {
        await api.post("/automation", payload);
      }
      onSaved?.();
    } catch (err) {
      setSaveError(err.response?.data?.error || err.message || "Failed to save automation");
      if (err.response?.data?.code === "FREE_AUTOMATION_LIMIT") openUpgrade("limit");
    } finally {
      setSaving(false);
    }
  };

  const retriggerMissedComments = async () => {
    setRetriggerNoticeKey(current => current + 1);
    if (retriggerInFlight.current) {
      setRetriggerResult({ tone: "info", message: "Already checking missed comments…" });
      return;
    }
    if (!editing) {
      setRetriggerResult({
        tone: "info",
        message: "Save the automation first, then reply to missed comments.",
      });
      return;
    }

    if (!isPro) {
      openUpgrade("manual");
      return;
    }

    try {
      retriggerInFlight.current = true;
      setRetriggering(true);
      setRetriggerResult(null);
      const { data } = await api.post(
        `/webhook/retrigger/${initialAutomation.id}`,
        { userEmail: user?.email }
      );
      const parts = [`Checked ${data.checked || 0} comments`];
      parts.push(data.processed ? `replied to ${data.processed} missed` : "no missed comments to reply to");
      if (data.already_handled) parts.push(`${data.already_handled} already had your DM`);
      if (data.failed) parts.push(`${data.failed} failed, try again later`);
      setRetriggerResult({
        tone: data.failed ? "warning" : "success",
        message: `${parts.join(", ")}.`,
      });
    } catch (err) {
      if (err.response?.data?.code === "PRO_REQUIRED") openUpgrade("manual");
      setRetriggerResult({
        tone: "error",
        message:
          err.response?.data?.error ||
          err.message ||
          "Failed to check missed comments.",
      });
    } finally {
      retriggerInFlight.current = false;
      setRetriggering(false);
    }
  };

  return (
    <div className="mx-auto mb-28 max-w-5xl rounded-lg border border-slate-200 bg-slate-50/70 shadow-sm">
      <div className="flex items-center rounded-t-lg border-b border-slate-200 bg-white px-4 py-4 sm:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-600 transition hover:bg-slate-50 hover:text-slate-950"
            title="Back to automations"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <div className="min-w-0 flex-1">
            <div className="flex max-w-xl items-center gap-1 rounded-md transition focus-within:bg-brand-50/50">
            <input
              ref={nameInputRef}
              style={{ width: `${Math.max(12, automationName.length + 1)}ch` }}
              value={automationName}
              onChange={(event) => setAutomationName(event.target.value)}
              aria-label="Automation name"
              maxLength={80}
              className="min-w-0 max-w-full border-0 bg-transparent p-0 text-lg font-bold text-slate-950 outline-none placeholder:text-slate-400 focus:ring-0 sm:text-xl"
              placeholder="Untitled automation"
            />
            <button type="button" aria-label="Edit automation name" title="Edit automation name"
              onClick={() => { nameInputRef.current?.focus(); nameInputRef.current?.select(); }}
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-400 transition hover:bg-brand-50 hover:text-brand-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-500">
              <Pencil aria-hidden="true" className="h-4 w-4" />
            </button>
            </div>
            <p className="mt-0.5 text-xs text-slate-500 sm:text-sm">Set a trigger, then choose what JustDMs should send.</p>
          </div>
        </div>
      </div>


      <div className="space-y-3 px-3 py-4 sm:space-y-4 sm:px-6 sm:py-6">
        <BuilderSection step="1" title={triggerType ? "Trigger" : "Select a trigger type"} complete={Boolean(triggerType)}>
          <TriggerDropdown
            value={triggerType}
            onChange={(value) => {
              setTriggerType(value);
              if (value === "dm" || value === "story") setOpeningEnabled(false);
            }}
            onClear={() => setTriggerType(null)}
          />
        </BuilderSection>

        {triggerType === "comment" && <BuilderSection step="2" title="Choose a post or reel" subtitle="The post or reel JustDMs listens to for comments." complete={Boolean(selectedPost)}>
          <SetupActionCard
            icon={Image}
            tone="pink"
            title={selectedPost ? "Post selected" : "Select a post or reel"}
            description={
              selectedPostData?.caption ||
              (selectedPost ? "Caption not available." : "Nothing selected yet.")
            }
            actionLabel={selectedPost ? "Change" : "Select"}
            imageUrl={selectedPostData?.thumbnail_url || selectedPostData?.media_url}
            onClick={() => setModal("post")}
          />
        </BuilderSection>}

        {triggerType && <BuilderSection
          step={messageTrigger ? "2" : "3"}
          title="Choose a keyword"
          subtitle={
            messageTrigger
              ? `${triggerType === "story" ? "Story replies" : "Incoming DMs"} that ${triggerMatchType === "contains" ? "contain" : "exactly match"} one of these start the automation.`
              : "Comments with one of these words start the automation."
          }
          complete={Boolean(triggerValue)}
        >
          <SetupActionCard
            icon={Languages}
            tone="blue"
            title={anyKeyword ? "Any keyword" : keywords.length ? `${keywords.length} ${keywords.length === 1 ? "keyword" : "keywords"}` : "Set up keywords"}
            description={anyKeyword ? "Every comment starts the automation." : "No keywords yet."}
            chips={anyKeyword ? [] : keywords}
            actionLabel={keywords.length || anyKeyword ? "Edit" : "Add"}
            onClick={() => setModal("keywords")}
          />
        </BuilderSection>}

        {triggerType === "comment" && <BuilderSection step="4" title="Public reply" subtitle="Posted under their comment so they know to check DMs." complete={Boolean(publicReply.trim())}>
          <SetupActionCard
            icon={MessageCircle}
            tone="green"
            title={
              commentReplies.length
                ? `${commentReplies.length} public ${commentReplies.length === 1 ? "reply" : "replies"}${commentReplies.length > 1 ? ", picked at random" : ""}`
                : "Set up comment replies"
            }
            description="Keep it short, like: Sent, check your DM."
            bubble={commentReplies[0]}
            actionLabel={commentReplies.length ? "Edit" : "Add"}
            onClick={() => setModal("replies")}
          />
        </BuilderSection>}


        {triggerType && <BuilderSection step={triggerType === "comment" ? "5" : "3"} title="Collect leads" subtitle="Optional: ask for name, email or phone before sending." complete={leadCapture.enabled}>
          <LeadCaptureCard value={leadCapture} onChange={setLeadCapture} />
        </BuilderSection>}

        {triggerType && <FlowPreview
          openingEnabled={openingEnabled}
          toggleOpeningEnabled={toggleOpeningEnabled}
          openingMessage={openingMessage}
          setOpeningMessage={setOpeningMessage}
          openingButtonText={openingButtonText}
          setOpeningButtonText={setOpeningButtonText}
          successMessage={successMessage}
          setSuccessMessage={setSuccessMessage}
          resourceType={resourceType}
          setResourceType={setResourceType}
          resourceButtons={resourceButtons}
          setResourceButtons={setResourceButtons}
          followRequired={followRequired && !leadCapture.enabled}
          setFollowRequired={setFollowRequired}
          leadCaptureOn={leadCapture.enabled}
          leadCapture={leadCapture}
          notFollowingMessage={notFollowingMessage}
          setNotFollowingMessage={setNotFollowingMessage}
          visitProfileButtonText={visitProfileButtonText}
          setVisitProfileButtonText={setVisitProfileButtonText}
          confirmFollowButtonText={confirmFollowButtonText}
          setConfirmFollowButtonText={setConfirmFollowButtonText}
          stillNotFollowingMessage={stillNotFollowingMessage}
          setStillNotFollowingMessage={setStillNotFollowingMessage}
          triggerType={triggerType}
        />}

        {triggerType === "comment" && (
          <MissedCommentsCard
            editing={editing}
            isPro={isPro}
            planLoading={planLoading}
            active={isActive}
            retriggering={retriggering}
            onRun={retriggerMissedComments}
            onUpgrade={() => openUpgrade("manual")}
            status={<RetriggerStatus loading={retriggering} result={retriggerResult} noticeKey={retriggerNoticeKey} className="mt-3" />}
          />
        )}
      </div>

      {/* Pinned to the bottom of the screen; md:left-64 clears the sidebar. */}
      <div className="fixed inset-x-0 bottom-0 z-[15] border-t border-slate-200 bg-white/95 px-4 shadow-[0_-4px_16px_rgba(15,23,42,0.06)] backdrop-blur sm:px-6 md:left-64 md:px-8">
        <div className="mx-auto max-w-5xl px-1 py-3 sm:px-6">
        {saveError && (
          <div role="alert" className="mb-3 flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5">
            <p className="min-w-0 flex-1 text-sm text-amber-900"><span className="font-semibold">Unable to save.</span> {saveError}</p>
            {/free plan|upgrade|active automations/i.test(saveError) && <button type="button" onClick={() => openUpgrade("limit")} className="shrink-0 rounded-md bg-white px-3 py-1 text-xs font-semibold text-brand-700 ring-1 ring-brand-200">View Pro plan</button>}
            <button type="button" aria-label="Dismiss save error" onClick={() => setSaveError("")} className="shrink-0 text-amber-800"><X className="h-4 w-4" /></button>
          </div>
        )}
        <div className="flex items-center gap-3">
          <p className="min-w-0 flex-1 text-xs leading-5 text-slate-500 sm:text-sm">
            {canSave
              ? editing ? "Changes go live as soon as you save." : "Your automation starts as soon as you save."
              : <span className="text-amber-700">{missingForSave}</span>}
          </p>
          <button type="button" onClick={onCancel} className="hidden h-10 rounded-lg px-4 text-sm font-semibold text-slate-600 transition hover:bg-slate-100 sm:inline-flex sm:items-center">
            Cancel
          </button>
          <button
            type="button"
            onClick={saveAutomation}
            disabled={saving || !canSave}
            className="btn-primary min-h-10 shrink-0 justify-center px-6"
          >
            {saving ? "Saving..." : editing ? "Save changes" : "Save"}
          </button>
        </div>
        </div>
      </div>

      {modal === "post" && (
        <PostModal
          posts={posts}
          selectedPost={selectedPost}
          setSelectedPost={setSelectedPost}
          onClose={() => setModal(null)}
        />
      )}
      {modal === "keywords" && (
        <KeywordsModal
          keywords={keywords}
          setKeywords={setKeywords}
          anyKeyword={anyKeyword}
          setAnyKeyword={setAnyKeyword}
          matchType={triggerMatchType}
          setMatchType={setTriggerMatchType}
          subject={TRIGGER_SUBJECT[triggerType] || "comment"}
          onClose={() => setModal(null)}
        />
      )}
      {modal === "replies" && (
        <RepliesModal
          replies={commentReplies}
          setReplies={setCommentReplies}
          onClose={() => setModal(null)}
        />
      )}
    </div>
  );
}

const LEAD_FIELD_OPTIONS = [
  { key: "name", label: "Name", placeholder: "What's your first name? 😊" },
  { key: "email", label: "Email", placeholder: "What's your best email address?" },
  { key: "phone", label: "Phone / WhatsApp", placeholder: "What's your WhatsApp number?" },
];

function LeadCaptureCard({ value, onChange }) {
  const toggleField = (key) => {
    const fields = value.fields.includes(key)
      ? value.fields.filter((field) => field !== key)
      : LEAD_FIELD_OPTIONS.map((option) => option.key).filter((field) => field === key || value.fields.includes(field));
    onChange({ ...value, fields });
  };
  return (
    <div className="rounded-lg border border-slate-200 bg-white">
      <div className="flex items-center gap-3 px-3 py-3 sm:gap-4 sm:px-4">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="text-sm font-semibold text-slate-900">Ask for details before sending</h4>
            {value.enabled && <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">ON</span>}
          </div>
          <p className="mt-0.5 text-xs leading-5 text-slate-500">
            JustDMs asks these questions in the DM, checks each answer, then sends your response. Answers appear in Contacts.
          </p>
        </div>
        <Toggle enabled={value.enabled} onChange={() => onChange({ ...value, enabled: !value.enabled })} />
      </div>
      {value.enabled && (
        <div className="space-y-4 border-t border-slate-100 p-3 sm:p-4">
          <label className="block">
            <span className="text-xs font-bold uppercase tracking-wide text-slate-500">Intro message (optional)</span>
            <input className="input mt-1.5" maxLength={300} value={value.intro}
              onChange={(event) => onChange({ ...value, intro: event.target.value })}
              placeholder="Before I send it, a couple of quick questions 🙂" />
          </label>
          <div className="space-y-3">
            {LEAD_FIELD_OPTIONS.map((option) => {
              const selected = value.fields.includes(option.key);
              return (
                <div key={option.key} className={`rounded-lg border p-3 transition ${selected ? "border-brand-200 bg-brand-50/40" : "border-slate-200"}`}>
                  <label className="flex cursor-pointer items-center gap-2 text-sm font-bold text-slate-900">
                    <input type="checkbox" className="h-4 w-4 accent-brand-600" checked={selected} onChange={() => toggleField(option.key)} />
                    {option.label}
                  </label>
                  {selected && (
                    <input className="input mt-2" maxLength={300}
                      value={value.questions[option.key] || ""}
                      onChange={(event) => onChange({ ...value, questions: { ...value.questions, [option.key]: event.target.value } })}
                      placeholder={option.placeholder} />
                  )}
                </div>
              );
            })}
          </div>
          {value.fields.length === 0 && <p className="text-xs font-semibold text-amber-700">Pick at least one detail to collect.</p>}
          <p className="text-xs leading-5 text-slate-500">
            If someone sends an invalid email or number, JustDMs asks again. After 3 tries it skips that question and still sends your response.
          </p>
        </div>
      )}
    </div>
  );
}

// Replies to comments the automation missed (posted before it existed or while it was off). Pro only.
function MissedCommentsCard({ editing, isPro, planLoading, active, retriggering, onRun, onUpgrade, status }) {
  const locked = !planLoading && !isPro;
  const blocked = !editing ? "Save this automation first, then come back here." : !active ? "Turn this automation on first." : "";
  return (
    <section className="rounded-lg border border-slate-200 bg-white p-3.5 shadow-sm sm:p-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
        <span className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-50 text-amber-600 ring-1 ring-amber-100 sm:flex">
          <RotateCcw className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-[15px] font-bold leading-6 text-slate-900 sm:text-base">Reply to missed comments</h3>
            <span className="inline-flex items-center gap-1 rounded-full bg-gradient-to-r from-amber-400 to-orange-500 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">
              <Crown className="h-3 w-3" /> Pro
            </span>
          </div>
          <p className="mt-1 text-xs leading-5 text-slate-500 sm:text-[13px]">
            Got comments before this automation was set up, or while it was paused? JustDMs checks the latest 250 comments on this post and sends your reply and DM to the ones that match your keywords. People who already got your DM are skipped.
          </p>
          {blocked && !locked && <p className="mt-2 text-xs font-semibold text-amber-700">{blocked}</p>}
        </div>
        {locked ? (
          <button type="button" onClick={onUpgrade} className="btn-primary min-h-10 shrink-0 justify-center px-4 text-sm">
            <Crown className="h-4 w-4" /> Upgrade to Pro
          </button>
        ) : (
          <button
            type="button"
            onClick={onRun}
            disabled={Boolean(blocked) || retriggering || planLoading}
            aria-busy={retriggering}
            className="inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-lg border border-brand-200 bg-brand-50 px-4 text-sm font-bold text-brand-700 transition hover:bg-brand-100 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <RotateCcw className={`h-4 w-4 ${retriggering ? "animate-spin" : ""}`} />
            {retriggering ? "Checking..." : "Check missed comments"}
          </button>
        )}
      </div>
      {status}
    </section>
  );
}

function BuilderSection({ step, title, subtitle, complete = false, children }) {
  return (
    <section className="rounded-lg border border-slate-200 bg-white p-3.5 shadow-sm sm:p-5">
      <div className="mb-3 flex items-start gap-3 sm:mb-4">
        <span
          aria-label={complete ? `Step ${step} done` : `Step ${step}`}
          className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${complete ? "bg-emerald-500 text-white" : "bg-white text-slate-700 ring-1 ring-slate-300"}`}
        >
          {complete ? <Check className="h-3.5 w-3.5" /> : step}
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-[15px] font-bold leading-6 text-slate-900 sm:text-base">{title}</h3>
          {subtitle && <p className="text-xs leading-5 text-slate-500 sm:text-[13px]">{subtitle}</p>}
        </div>
      </div>
      {children}
    </section>
  );
}

function TriggerDropdown({ value, onChange, onClear }) {
  const selectedOption = TRIGGER_OPTIONS.find((option) => option.value === value);

  if (selectedOption) {
    const SelectedIcon = selectedOption.icon === "message" ? MessageCircle : Instagram;
    return (
      <div className="flex items-center gap-3 rounded-lg border border-brand-100 bg-brand-50/40 px-3 py-3 sm:px-4">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-brand-600 text-white shadow-sm">
          <SelectedIcon className="h-4 w-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-slate-900">{selectedOption.title}</span>
          <span className="mt-0.5 block text-xs leading-5 text-slate-500">{selectedOption.description}</span>
        </span>
        <button
          type="button"
          onClick={onClear}
          className={`${FLOW_ACTION} shrink-0`}
          title="Change trigger type"
        >
          <X className="h-3.5 w-3.5" /> <span className="hidden sm:inline">Change</span>
        </button>
      </div>
    );
  }

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {TRIGGER_OPTIONS.map((option) => {
        const selected = option.value === value;
        const TriggerIcon = option.icon === "message" ? MessageCircle : Instagram;
        return (
          <button
            key={option.value}
            type="button"
            disabled={!option.available}
            onClick={() => option.available && onChange(option.value)}
            aria-pressed={selected}
            className={`group relative flex min-h-[90px] items-start gap-3 rounded-lg border p-4 text-left transition ${
              !option.available
                ? "cursor-not-allowed border-slate-200 bg-slate-50 opacity-60"
                : selected
                  ? "border-brand-500 bg-brand-50/60 shadow-[0_0_0_2px_rgba(63,81,181,0.08)]"
                  : "border-slate-200 bg-white hover:border-brand-300 hover:bg-brand-50/30"
            }`}
          >
            <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${selected ? "bg-brand-600 text-white" : "bg-slate-50 text-brand-600"}`}>
              <TriggerIcon className="h-5 w-5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block pr-6 text-sm font-bold leading-5 text-slate-950">{option.title}</span>
              <span className="mt-1 block text-xs leading-5 text-slate-500">{option.description}</span>
            </span>
            {selected && option.available && (
              <span className="absolute right-3 top-3 flex h-5 w-5 items-center justify-center rounded-full bg-brand-600 text-white">
                <Check className="h-3.5 w-3.5" />
              </span>
            )}
            {!option.available && (
              <span className="absolute right-3 top-3 rounded-full bg-white px-2 py-0.5 text-[10px] font-bold text-slate-500 ring-1 ring-slate-200">Soon</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

// A setup row: tinted icon (or post thumbnail), summary, and an Edit/Select action.
function SetupActionCard({
  icon: Icon,
  tone = "blue",
  title,
  description,
  chips = [],
  bubble,
  actionLabel,
  imageUrl,
  onClick,
}) {
  const shownChips = chips.slice(0, 8);
  return (
    <button
      type="button"
      onClick={onClick}
      className="group flex w-full items-center gap-2.5 rounded-lg border border-slate-200 bg-white px-3 py-3 text-left sm:gap-3 transition hover:border-brand-200 hover:bg-brand-50/30 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-500 sm:px-4"
    >
      {imageUrl ? (
        <img src={imageUrl} alt="" className="h-12 w-12 shrink-0 rounded-lg object-cover ring-1 ring-slate-200" />
      ) : (
        <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ring-1 ${FLOW_TONES[tone]}`}>
          <Icon className="h-4 w-4" />
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 break-words text-sm font-semibold leading-5 text-slate-900">{title}</span>
        {shownChips.length > 0 ? (
          <span className="mt-1.5 flex flex-wrap gap-1.5">
            {shownChips.map((chip) => (
              <span key={chip} className="max-w-[10rem] truncate rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                {chip}
              </span>
            ))}
            {chips.length > shownChips.length && (
              <span className="rounded-md px-1 py-0.5 text-xs font-medium text-slate-400">+{chips.length - shownChips.length} more</span>
            )}
          </span>
        ) : bubble ? (
          <span className="mt-1.5 line-clamp-2 max-w-full break-words rounded-2xl rounded-tl-md bg-slate-100 px-3 py-1.5 text-xs leading-5 text-slate-700 sm:w-fit">
            {bubble}
          </span>
        ) : (
          <span className="mt-0.5 line-clamp-2 text-xs leading-5 text-slate-500">{description}</span>
        )}
      </span>
      <span className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-brand-700 transition group-hover:border-brand-200">
        {actionLabel === "Edit" || actionLabel === "Change" ? <Pencil className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
        {actionLabel}
      </span>
    </button>
  );
}

function PostModal({ posts, selectedPost, setSelectedPost, onClose }) {
  return (
    <Modal
      title="Select Post or Reel"
      onClose={onClose}
      action={
        <button
          type="button"
          onClick={onClose}
          disabled={!selectedPost}
          className="btn-primary min-h-10 justify-center px-4 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Check className="h-4 w-4" />
          Confirm
        </button>
      }
    >
      <div className="mb-4 flex items-center justify-between gap-3 rounded-lg border border-brand-100 bg-brand-50/50 px-4 py-3">
        <div>
          <p className="text-sm font-bold text-slate-900">Choose one post or reel</p>
          <p className="mt-0.5 text-xs text-slate-500">The automation will listen for matching comments on this media.</p>
        </div>
        {selectedPost && (
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-bold text-emerald-700">
            <Check className="h-3.5 w-3.5" /> Selected
          </span>
        )}
      </div>
      <PostSelector posts={posts} selectedPost={selectedPost} onSelect={setSelectedPost} />
    </Modal>
  );
}

function KeywordsModal({
  keywords,
  setKeywords,
  anyKeyword,
  setAnyKeyword,
  matchType,
  setMatchType,
  subject = "comment",
  onClose,
}) {
  const [draft, setDraft] = useState("");

  const addKeyword = () => {
    const value = draft.trim().toLowerCase();
    if (!value || keywords.includes(value)) return;
    setKeywords([...keywords, value]);
    setDraft("");
  };

  return (
    <Modal
      title="Setup Keywords"
      onClose={onClose}
      action={
        <button
          type="button"
          onClick={onClose}
          disabled={!anyKeyword && keywords.length === 0}
          className="btn-primary min-h-10 justify-center px-4 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Check className="h-4 w-4" />
          Confirm
        </button>
      }
    >
      <div className="mb-5 rounded-lg border border-brand-100 bg-brand-50/50 px-4 py-3">
        <p className="text-sm font-bold text-slate-900">Choose what starts this automation</p>
        <p className="mt-1 text-xs leading-5 text-slate-500">
          Keywords are not case-sensitive. For example, Link and link are treated the same.
        </p>
      </div>

      {subject === "DM" && (
        <div className="mb-5">
          <p className="mb-2 text-sm font-bold text-slate-700">How should it match?</p>
          <div className="grid grid-cols-2 rounded-lg bg-slate-100 p-1">
            {[{ value: "exact", label: "Exact match" }, { value: "contains", label: "Contains word" }].map((option) => (
              <button
                key={option.value}
                type="button"
                onClick={() => setMatchType(option.value)}
                className={`rounded-md px-3 py-2.5 text-sm font-bold transition ${
                  matchType === option.value
                    ? "bg-white text-brand-700 shadow-sm"
                    : "text-slate-500 hover:text-slate-800"
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="rounded-lg border border-slate-200 bg-white p-4">
        <label className="mb-2 block text-sm font-bold text-slate-700">Add keywords</label>
        <div className="flex flex-col gap-3 sm:flex-row">
          <input
            className="input text-base"
            placeholder="Type a keyword, e.g. link"
            value={draft}
            disabled={anyKeyword}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                addKeyword();
              }
            }}
          />
          <button
            type="button"
            onClick={addKeyword}
            disabled={anyKeyword || !draft.trim()}
            className="btn-secondary justify-center disabled:cursor-not-allowed disabled:opacity-50 sm:w-28"
          >
            <Plus className="h-4 w-4" />
            Add
          </button>
        </div>

        <div className="mt-4 min-h-12 rounded-lg border border-dashed border-slate-200 bg-slate-50/60 p-3">
          <div className="flex flex-wrap gap-2">
            {keywords.map((keyword) => (
              <button
                key={keyword}
                type="button"
                onClick={() => setKeywords(keywords.filter((item) => item !== keyword))}
                disabled={anyKeyword}
                className="inline-flex items-center gap-2 rounded-full bg-brand-600 px-3 py-1.5 text-sm font-bold text-white transition hover:bg-brand-700 disabled:opacity-40"
              >
                {keyword}
                <X className="h-3.5 w-3.5" />
              </button>
            ))}
            {!anyKeyword && keywords.length === 0 && (
              <span className="text-sm font-medium text-slate-400">No keywords added yet</span>
            )}
            {anyKeyword && (
              <span className="inline-flex items-center gap-2 rounded-full bg-emerald-100 px-3 py-1.5 text-sm font-bold text-emerald-700">
                <Check className="h-3.5 w-3.5" /> Every {subject} will trigger
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="mt-4 flex items-center justify-between gap-4 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
        <div>
          <span className="text-sm font-bold text-slate-950">Trigger for any {subject}</span>
          <p className="mt-0.5 text-xs leading-5 text-slate-500">Ignore keywords and run for every incoming {subject}.</p>
        </div>
        <Toggle enabled={anyKeyword} onChange={() => setAnyKeyword(!anyKeyword)} />
      </div>
    </Modal>
  );
}

function RepliesModal({ replies, setReplies, onClose }) {
  const currentReplies = replies.length ? replies : DEFAULT_REPLIES;

  const updateReply = (index, value) => {
    const next = [...currentReplies];
    next[index] = value;
    setReplies(next);
  };

  const removeReply = (index) => {
    setReplies(currentReplies.filter((_, itemIndex) => itemIndex !== index));
  };

  return (
    <Modal
      title="Setup Comment Replies"
      onClose={onClose}
      action={
        <button type="button" onClick={onClose} className="btn-primary min-h-10 justify-center px-4">
          <Check className="h-4 w-4" />
          Confirm
        </button>
      }
    >
      <div className="mb-5 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
        <p className="text-sm font-bold text-slate-900">Random public replies</p>
        <p className="mt-1 text-xs leading-5 text-slate-500">
          JustDMs rotates these replies to keep comment responses natural. Add at least one.
        </p>
      </div>
      <div className="space-y-3">
        {currentReplies.map((reply, index) => (
          <div key={index} className="group rounded-lg border border-slate-200 bg-white p-3 transition focus-within:border-brand-300 focus-within:ring-2 focus-within:ring-brand-100 sm:p-4">
            <div className="mb-2 flex items-center justify-between gap-3">
              <span className="inline-flex items-center gap-2 text-xs font-bold uppercase text-slate-500">
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-slate-950 text-[11px] text-white">{index + 1}</span>
                Reply {index + 1}
              </span>
            <button
              type="button"
              onClick={() => removeReply(index)}
                disabled={currentReplies.length === 1}
                className="rounded-lg p-2 text-slate-400 transition hover:bg-red-50 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-30"
              title="Delete reply"
            >
                <Trash2 className="h-4 w-4" />
            </button>
            </div>
            <textarea
              className="min-h-[72px] w-full resize-none border-0 bg-transparent text-sm leading-6 text-slate-800 outline-none placeholder:text-slate-400"
              value={reply}
              onChange={(event) => updateReply(index, event.target.value)}
              placeholder="Example: Sent! Check your DM."
              maxLength={300}
            />
            <p className="mt-1 text-right text-[11px] font-medium text-slate-400">{reply.length}/300</p>
          </div>
        ))}
      </div>
      <button
        type="button"
        onClick={() => setReplies([...currentReplies, "Check your DM"])}
        className="mt-4 flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-brand-300 bg-brand-50/30 px-5 py-3 text-sm font-bold text-brand-700 transition hover:border-brand-500 hover:bg-brand-50"
      >
        <Plus className="h-4 w-4" />
        Add another reply
      </button>
    </Modal>
  );
}

function FlowPreview({
  openingEnabled,
  toggleOpeningEnabled,
  openingMessage,
  setOpeningMessage,
  openingButtonText,
  setOpeningButtonText,
  successMessage,
  setSuccessMessage,
  resourceType,
  setResourceType,
  resourceButtons,
  setResourceButtons,
  followRequired,
  setFollowRequired,
  leadCaptureOn = false,
  leadCapture = null,
  notFollowingMessage,
  setNotFollowingMessage,
  visitProfileButtonText,
  setVisitProfileButtonText,
  confirmFollowButtonText,
  setConfirmFollowButtonText,
  stillNotFollowingMessage,
  setStillNotFollowingMessage,
  triggerType,
}) {
  const [addResponseOpen, setAddResponseOpen] = useState(false);
  const [followEditorOpen, setFollowEditorOpen] = useState(false);
  const responseEditorRef = useRef(null);

  const addResponseText = () => {
    setSuccessMessage((current) => current.trim() || DEFAULT_SUCCESS);
    setAddResponseOpen(false);
    requestAnimationFrame(() => {
      responseEditorRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "center",
      });
      responseEditorRef.current?.focus();
      responseEditorRef.current?.select();
    });
  };

  const clearResponse = () => {
    setSuccessMessage("");
    setResourceType("text");
    setResourceButtons([{ label: "Open Details", url: "" }]);
  };

  const addTextResponse = () => {
    setResourceType("text");
    addResponseText();
  };

  const addLinkResponse = () => {
    setResourceType("link");
    setResourceButtons((current) =>
      current.length ? current : [{ label: "Open Details", url: "" }]
    );
    addResponseText();
  };

  const updateResourceButton = (index, field, value) => {
    setResourceButtons((current) =>
      current.map((button, buttonIndex) =>
        buttonIndex === index ? { ...button, [field]: value } : button
      )
    );
  };

  const isComment = triggerType === "comment";
  const showOpening = isComment && !leadCaptureOn;
  const showFollow = isComment && !leadCaptureOn;
  const leadQuestions = leadCaptureOn && leadCapture
    ? LEAD_FIELD_OPTIONS.filter((option) => leadCapture.fields.includes(option.key))
        .map((option) => leadCapture.questions?.[option.key] || option.placeholder)
    : [];
  let stepNumber = 0;
  const nextStep = () => { stepNumber += 1; return stepNumber; };

  return (
    <section className="rounded-lg border border-slate-200 bg-white p-3.5 shadow-sm sm:p-5">
      <div className="mb-5 flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-brand-500 to-violet-600 text-white shadow-sm">
          <Zap className="h-4 w-4" />
        </span>
        <div className="min-w-0">
          <h3 className="text-[15px] font-bold leading-6 text-slate-900 sm:text-base">Response flow</h3>
          <p className="text-xs leading-5 text-slate-500 sm:text-sm">
            {triggerType === "story"
              ? "What JustDMs sends when a reply to your story matches."
              : triggerType === "dm"
              ? "What JustDMs sends when an incoming DM matches."
              : "What happens in the DM after the public comment reply."}
          </p>
        </div>
      </div>

      <ol className="relative space-y-3 before:absolute before:bottom-6 before:left-[13.5px] before:top-6 before:w-px before:bg-slate-200">
        {showOpening && (
          <FlowStep
            number={nextStep()}
            icon={MessageCircle}
            tone="blue"
            title="Opening message"
            subtitle="First DM, with a button to get the details."
            badge={openingEnabled ? "On" : "Off"}
            badgeOn={openingEnabled}
            actions={<Toggle enabled={openingEnabled} onChange={toggleOpeningEnabled} label="Opening message" />}
          >
            {openingEnabled ? (
              <MessageCard
                message={openingMessage}
                buttonLabel={openingButtonText}
                onMessageChange={setOpeningMessage}
                onButtonChange={setOpeningButtonText}
              />
            ) : (
              <p className="rounded-lg bg-amber-50 px-3 py-2.5 text-xs font-medium leading-5 text-amber-800">
                Off: the resource message is sent right after the public comment reply.
              </p>
            )}
          </FlowStep>
        )}

        {leadCaptureOn && (
          <FlowStep
            number={nextStep()}
            icon={ClipboardList}
            tone="pink"
            title="Lead questions"
            subtitle="Sent as the first DM. Each answer is checked before the next question."
            badge="Collect leads"
            badgeOn
          >
            <div className="space-y-2">
              {leadQuestions.map((question, index) => (
                <DmBubble key={question + index}>
                  {index === 0 && leadCapture?.intro ? `${leadCapture.intro}\n\n${question}` : question}
                </DmBubble>
              ))}
              {!leadQuestions.length && <p className="text-xs text-amber-700">Pick at least one detail in Collect leads.</p>}
            </div>
          </FlowStep>
        )}

        {showFollow && (
          <FlowStep
            number={nextStep()}
            icon={Crown}
            tone="amber"
            title="Ask for follow"
            subtitle={openingEnabled
              ? "Only followers get the resource."
              : "Turn on the opening message to use the follow check."}
            badge={followRequired ? "On" : "Off"}
            badgeOn={followRequired}
            actions={(
              <>
                {openingEnabled && followRequired && (
                  <button type="button" onClick={() => setFollowEditorOpen(true)} className={`${FLOW_ACTION}`}>
                    <Pencil className="h-3.5 w-3.5" /> Edit
                  </button>
                )}
                <Toggle enabled={followRequired} disabled={!openingEnabled} onChange={() => setFollowRequired(!followRequired)} label="Ask for follow" />
              </>
            )}
          >
            {openingEnabled && followRequired && (
              <FollowGateCard
                notFollowingMessage={notFollowingMessage}
                visitProfileButtonText={visitProfileButtonText}
                confirmFollowButtonText={confirmFollowButtonText}
                stillNotFollowingMessage={stillNotFollowingMessage}
              />
            )}
          </FlowStep>
        )}

        <FlowStep
          number={nextStep()}
          icon={Gift}
          tone="green"
          title="Resource message"
          subtitle={triggerType === "story"
            ? "Sent as soon as a story reply matches."
            : triggerType === "dm"
            ? "Sent as soon as an incoming DM matches."
            : leadCaptureOn
            ? "Sent after the person answers your questions."
            : followRequired
            ? "Sent after Get Details, once the follow check passes."
            : "Sent after the person taps Get Details."}
          actions={(
            <button type="button" onClick={clearResponse} className={`${FLOW_ACTION} text-slate-400 hover:bg-red-50 hover:text-red-600`} title="Clear response" aria-label="Clear response">
              <Trash2 className="h-4 w-4" />
            </button>
          )}
        >
          <div className="space-y-4">
            <label className="block">
              <span className="mb-1.5 flex items-center justify-between text-xs font-semibold text-slate-600">
                Message
                <span className="font-medium text-slate-400">{successMessage.length}/1000</span>
              </span>
              <textarea
                ref={responseEditorRef}
                className="input min-h-[96px] resize-y py-2.5 text-sm leading-6"
                value={successMessage}
                onChange={(event) => setSuccessMessage(event.target.value)}
                maxLength={1000}
                placeholder="Here's the guide you asked for 🎁"
              />
            </label>

            {resourceType === "link" && (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-3">
                  <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-600">
                    <Link2 className="h-3.5 w-3.5" /> Link buttons <span className="font-medium text-slate-400">· up to 3</span>
                  </span>
                  {resourceButtons.length < 3 && (
                    <button
                      type="button"
                      onClick={() => setResourceButtons((current) => [...current, { label: `Open Link ${current.length + 1}`, url: "" }])}
                      className="inline-flex items-center gap-1 text-xs font-bold text-brand-600 hover:text-brand-700"
                    >
                      <Plus className="h-3.5 w-3.5" /> Add button
                    </button>
                  )}
                </div>
                {resourceButtons.map((button, index) => (
                  <div key={index} className="grid gap-2 rounded-lg border border-slate-200 bg-slate-50/60 p-2.5 sm:grid-cols-[minmax(0,0.75fr)_minmax(0,1.25fr)_auto] sm:items-center">
                    <input
                      className="input h-10 bg-white text-sm"
                      value={button.label}
                      onChange={(event) => updateResourceButton(index, "label", event.target.value)}
                      placeholder="Button label"
                      aria-label={`Button ${index + 1} label`}
                      maxLength={20}
                    />
                    <input
                      className="input h-10 bg-white text-sm"
                      value={button.url}
                      onChange={(event) => updateResourceButton(index, "url", event.target.value)}
                      placeholder="https://…"
                      aria-label={`Button ${index + 1} link`}
                      type="url"
                    />
                    {resourceButtons.length > 1 ? (
                      <button
                        type="button"
                        onClick={() => setResourceButtons((current) => current.filter((_, buttonIndex) => buttonIndex !== index))}
                        className={`${FLOW_ACTION} justify-self-end text-slate-400 hover:bg-red-50 hover:text-red-600`}
                        title={`Remove button ${index + 1}`}
                        aria-label={`Remove button ${index + 1}`}
                      >
                        <X className="h-4 w-4" />
                      </button>
                    ) : <span className="hidden sm:block sm:w-8" />}
                  </div>
                ))}
              </div>
            )}

            {(successMessage.trim() || resourceType === "link") && (
              <div>
                <p className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-500"><Eye className="h-3.5 w-3.5" /> Preview</p>
                <DmBubble buttons={resourceType === "link" ? resourceButtons.map((button) => button.label || "Open link") : []}>
                  {successMessage || " "}
                </DmBubble>
              </div>
            )}

            {isComment && followRequired && !leadCaptureOn && (
              <p className="flex items-center gap-2 text-xs font-semibold text-emerald-700">
                <ShieldCheck className="h-4 w-4" /> Protected by the follow check
              </p>
            )}
          </div>
        </FlowStep>
      </ol>

      <button
        type="button"
        onClick={() => setAddResponseOpen(true)}
        className="mt-4 flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-brand-300 bg-brand-50/40 py-3 text-sm font-bold text-brand-700 transition hover:border-brand-400 hover:bg-brand-50"
      >
        <Plus className="h-4 w-4" />
        Change response type
      </button>

      {addResponseOpen && (
        <AddResponseModal
          onAddText={addTextResponse}
          onAddLink={addLinkResponse}
          onClose={() => setAddResponseOpen(false)}
        />
      )}

      {followEditorOpen && (
        <FollowGateModal
          notFollowingMessage={notFollowingMessage}
          setNotFollowingMessage={setNotFollowingMessage}
          visitProfileButtonText={visitProfileButtonText}
          setVisitProfileButtonText={setVisitProfileButtonText}
          confirmFollowButtonText={confirmFollowButtonText}
          setConfirmFollowButtonText={setConfirmFollowButtonText}
          stillNotFollowingMessage={stillNotFollowingMessage}
          setStillNotFollowingMessage={setStillNotFollowingMessage}
          onClose={() => setFollowEditorOpen(false)}
        />
      )}
    </section>
  );
}

const FLOW_ACTION = "inline-flex h-8 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-slate-500 transition hover:bg-slate-100 hover:text-slate-900";

const FLOW_TONES = {
  blue: "bg-blue-50 text-blue-600 ring-blue-100",
  pink: "bg-pink-50 text-pink-600 ring-pink-100",
  amber: "bg-amber-50 text-amber-600 ring-amber-100",
  green: "bg-emerald-50 text-emerald-600 ring-emerald-100",
};

// One step of the response flow: numbered dot on the timeline, then a card.
function FlowStep({ number, icon: Icon, tone = "blue", title, subtitle, badge, badgeOn = false, actions, children }) {
  return (
    <li className="relative flex gap-2 sm:gap-3">
      <span className="relative mt-3 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white text-xs font-bold text-slate-700 ring-1 ring-slate-200">
        {number}
      </span>
      <div className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white">
        <div className="flex items-center gap-3 px-3 py-3 sm:px-4">
          <span className={`hidden h-9 w-9 shrink-0 items-center justify-center rounded-lg ring-1 sm:flex ${FLOW_TONES[tone]}`}>
            <Icon className="h-4 w-4" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="text-sm font-bold text-slate-900">{title}</h4>
              {badge && (
                <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${badgeOn ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>
                  {badge}
                </span>
              )}
            </div>
            {subtitle && <p className="mt-0.5 text-xs leading-5 text-slate-500">{subtitle}</p>}
          </div>
          {actions && <div className="flex shrink-0 items-center gap-1.5">{actions}</div>}
        </div>
        {children && <div className="border-t border-slate-100 px-3 py-3 sm:px-4 sm:py-4">{children}</div>}
      </div>
    </li>
  );
}

// A DM as the follower sees it: grey chat bubble with optional buttons.
function DmBubble({ children, buttons = [] }) {
  return (
    <div className="max-w-sm">
      <div className="overflow-hidden rounded-2xl rounded-tl-md bg-slate-100">
        <p className="whitespace-pre-line px-3.5 py-2.5 text-sm leading-6 text-slate-800">{children}</p>
        {buttons.map((label, index) => (
          <div key={index} className="border-t border-white px-3.5 py-2 text-center text-sm font-semibold text-brand-600">
            {label}
          </div>
        ))}
      </div>
    </div>
  );
}

function FollowGateCard({
  notFollowingMessage,
  visitProfileButtonText,
  confirmFollowButtonText,
  stillNotFollowingMessage,
}) {
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div>
        <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-amber-700">If not following</p>
        <DmBubble buttons={[visitProfileButtonText, confirmFollowButtonText]}>{notFollowingMessage}</DmBubble>
      </div>
      <div>
        <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-amber-700">If still not following</p>
        <DmBubble>{stillNotFollowingMessage}</DmBubble>
      </div>
    </div>
  );
}

function AddResponseModal({
  onAddText,
  onAddLink,
  onClose,
}) {
  return (
    <Modal title="Add Response" onClose={onClose}>
      <div>
        <p className="mb-5 text-sm leading-6 text-slate-500">
          Choose how the final response should be delivered. You can change it later.
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
        <ResponseOption
          title="Text Message"
          description="Send a clean text-only reply"
          icon={<MessageCircle className="h-5 w-5" />}
          onClick={onAddText}
        />
        <ResponseOption
          title="Send Link"
          description="Send text with up to three URL buttons"
          icon={<Link2 className="h-5 w-5" />}
          highlighted
          onClick={onAddLink}
        />
        </div>
      </div>
    </Modal>
  );
}

function ResponseOption({
  title,
  description,
  icon,
  highlighted = false,
  disabled = false,
  onClick,
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`group relative flex min-h-[132px] w-full flex-col items-start gap-3 rounded-lg border p-4 text-left transition ${
        highlighted
          ? "border-brand-200 bg-brand-50/40 hover:border-brand-400 hover:bg-brand-50"
          : "border-slate-200 bg-white hover:border-brand-300 hover:bg-slate-50"
      } ${
        disabled ? "cursor-not-allowed opacity-60" : "hover:-translate-y-0.5 hover:shadow-md"
      }`}
    >
      <span
        className={`flex h-10 w-10 items-center justify-center rounded-lg ${
          highlighted ? "bg-brand-600 text-white" : "bg-slate-100 text-slate-600"
        }`}
      >
        {icon || <MessageCircle className="h-5 w-5" />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-base font-bold text-slate-950">{title}</span>
        <span className="mt-1 block text-sm leading-5 text-slate-500">
          {description}
        </span>
      </span>
      <ChevronUp className="absolute right-4 top-4 h-4 w-4 rotate-90 text-slate-400 transition group-hover:text-brand-600" />
    </button>
  );
}

function FollowGateModal({
  notFollowingMessage,
  setNotFollowingMessage,
  visitProfileButtonText,
  setVisitProfileButtonText,
  confirmFollowButtonText,
  setConfirmFollowButtonText,
  stillNotFollowingMessage,
  setStillNotFollowingMessage,
  onClose,
}) {
  return (
    <Modal title="Ask For Follow" onClose={onClose}>
      <div className="space-y-5">
        <label className="block">
          <span className="mb-2 block text-sm font-bold text-slate-700">
            Not-following message
          </span>
          <textarea
            className="input min-h-[150px] resize-none"
            value={notFollowingMessage}
            onChange={(event) => setNotFollowingMessage(event.target.value)}
          />
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className="mb-2 block text-sm font-bold text-slate-700">
              Visit profile button
            </span>
            <input
              className="input"
              value={visitProfileButtonText}
              onChange={(event) => setVisitProfileButtonText(event.target.value)}
            />
          </label>
          <label className="block">
            <span className="mb-2 block text-sm font-bold text-slate-700">
              Confirm follow button
            </span>
            <input
              className="input"
              value={confirmFollowButtonText}
              onChange={(event) => setConfirmFollowButtonText(event.target.value)}
            />
          </label>
        </div>
        <label className="block">
          <span className="mb-2 block text-sm font-bold text-slate-700">
            Still-not-following message
          </span>
          <textarea
            className="input min-h-[110px] resize-none"
            value={stillNotFollowingMessage}
            onChange={(event) => setStillNotFollowingMessage(event.target.value)}
          />
        </label>
        <button
          type="button"
          onClick={onClose}
          className="btn-primary w-full justify-center py-4 text-lg"
        >
          Confirm
        </button>
      </div>
    </Modal>
  );
}

function MessageCard({ message, buttonLabel, onMessageChange, onButtonChange }) {
  const [editing, setEditing] = useState(false);

  if (editing) {
    return (
      <div className="space-y-3">
        <label className="block">
          <span className="mb-1.5 block text-xs font-semibold text-slate-600">Message</span>
          <textarea
            className="input min-h-[110px] resize-y py-2.5 text-sm leading-6"
            value={message}
            onChange={(event) => onMessageChange(event.target.value)}
          />
          <span className="mt-1 block text-[11px] text-slate-400">Use {"{{first_name}}"} to greet them by name.</span>
        </label>
        <label className="block">
          <span className="mb-1.5 block text-xs font-semibold text-slate-600">Button label</span>
          <input className="input h-10 text-sm" value={buttonLabel} maxLength={20} onChange={(event) => onButtonChange(event.target.value)} />
        </label>
        <button type="button" onClick={() => setEditing(false)} className="btn-primary px-4 py-2 text-sm">
          <Check className="h-4 w-4" /> Done
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
      <DmBubble buttons={[buttonLabel || "Get Details"]}>{message}</DmBubble>
      <button type="button" onClick={() => setEditing(true)} className={`${FLOW_ACTION} shrink-0 self-end sm:self-start`}>
        <Pencil className="h-3.5 w-3.5" /> Edit
      </button>
    </div>
  );
}

function Modal({ title, onClose, children, action = null }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 backdrop-blur-sm sm:items-center sm:px-4 sm:py-8">
      <div className="max-h-[92vh] w-full max-w-3xl overflow-auto rounded-t-xl border border-slate-200 bg-white shadow-2xl sm:rounded-xl">
        <div className="sticky top-0 z-10 flex items-center justify-between gap-4 border-b border-slate-100 bg-white/95 px-5 py-4 backdrop-blur sm:px-6">
          <div>
            <h2 className="text-lg font-bold text-slate-950 sm:text-xl">{title}</h2>
            <p className="mt-0.5 text-xs text-slate-500">Configure this step for your automation</p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {action}
            <button
              type="button"
              onClick={onClose}
              className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 text-slate-600 transition hover:bg-slate-50 hover:text-slate-950"
              aria-label="Close dialog"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>
        <div className="px-5 py-5 sm:px-6 sm:py-6">{children}</div>
      </div>
    </div>
  );
}

function Toggle({ enabled, onChange, disabled = false, label }) {
  return (
    <button
      type="button"
      role="switch"
      onClick={onChange}
      disabled={disabled}
      aria-checked={enabled}
      aria-label={label}
      className={`relative h-6 w-11 shrink-0 rounded-full transition focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-45 ${
        enabled ? "bg-brand-600" : "bg-slate-200"
      }`}
    >
      <span
        className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow-sm transition-all ${
          enabled ? "left-[22px]" : "left-0.5"
        }`}
      />
    </button>
  );
}

function splitKeywords(value) {
  const normalized = String(value || "").trim();
  if (!normalized || normalized === "*") return DEFAULT_KEYWORDS;
  return normalized
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function splitReplies(value) {
  const normalized = String(value || "").trim();
  if (!normalized) return DEFAULT_REPLIES;
  return normalized
    .split(REPLY_SEPARATOR)
    .map((item) => item.trim())
    .filter(Boolean);
}
