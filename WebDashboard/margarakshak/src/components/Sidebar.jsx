import { tripPhase } from "../utils/tripPhase";
import { useState } from "react";
import DeviceCard from "./DeviceCard";
import { useAuth } from "../context/AuthContext";
import { cardForDevice } from "../utils/helpers";
import GovtIdViewer from "./GovtIdViewer";

export default function Sidebar({
  devices,
  selected,
  onSelect,
  onManageIds,
  travelCards = [],
  safetyAssessments = {},
  onDeleteCompletedCard,
  selectedCard,
  onSelectTravelCard,
}) {
  const { auth } = useAuth();

  const [search, setSearch] = useState("");
  const [copied, setCopied] = useState(false);

  const isAdmin = auth?.role === "admin";
  const trackedIds = auth?.trackedCardIds || [];

  // Admins browse every device. Regular users never see raw devices: they see the TRAVEL CARDS whose ID they
  // added (trackedIds are travel card ids), newest first.
  let visibleNames = isAdmin ? Object.keys(devices) : [];

  const trackedCards = !isAdmin
    ? travelCards
        .filter((card) => trackedIds.includes(card.id))
        .sort((a, b) => String(b.created_at || "").localeCompare(String(a.created_at || "")))
    : [];

  if (isAdmin && search.trim()) {
    const q = search.toLowerCase();

    visibleNames = visibleNames.filter((n) => {
      const card = cardForDevice(travelCards, n, devices[n]);

      return (
        n.toLowerCase().includes(q) ||
        devices[n]?.userId?.toLowerCase().includes(q) ||
        card?.full_name?.toLowerCase().includes(q)
      );
    });
  }

  // This is deliberately based on travel_cards rather than GPS devices: a
  // completed trip remains browsable even when it has no current location.
  const adminCardGroups = isAdmin
    ? Object.entries(
        travelCards
          .filter((card) => {
            const q = search.trim().toLowerCase();
            return !q || card.user_id?.toLowerCase().includes(q) || card.full_name?.toLowerCase().includes(q);
          })
          .reduce((groups, card) => {
            (groups[card.user_id] ||= []).push(card);
            return groups;
          }, {})
      )
        .map(([userId, cards]) => [userId, cards.slice().sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')))])
        .sort(([, a], [, b]) => String(b[0]?.created_at || '').localeCompare(String(a[0]?.created_at || '')))
    : [];
  // A GPS feed can pre-date the travel-card flow (or be a deliberately
  // created test identity). Keep it visible to admins, but do not inflate the
  // travel-card count or pretend it belongs to a trip.
  const unregisteredDeviceNames = isAdmin
    ? visibleNames.filter((key) => !travelCards.some((card) => card.user_id === devices[key]?.userId))
    : [];

  function copyId() {
    navigator.clipboard.writeText(auth.id);
    setCopied(true);

    setTimeout(() => setCopied(false), 2000);
  }

  function handleSelect(name) {
    onSelect(name);

    const card = cardForDevice(travelCards, name, devices[name]);

    onSelectTravelCard?.(card || null);
  }

  function handleCardSelect(card) {
    onSelectTravelCard?.(card);
    // A completed card may not have a retained location. In that case keep
    // the detail visible without selecting a nonexistent map device.
    const deviceKey = Object.keys(devices).find((key) => key === card.id);
    onSelect(deviceKey || null);
  }

  // Get display name for a device
  function getDisplayName(deviceId) {
    const card = cardForDevice(travelCards, deviceId, devices[deviceId]);

    return card?.full_name || null;
  }

  return (
    <aside>
      <div className="sidebar-header">
        <div className="sidebar-title-row">
          <div className="sidebar-title">
            {isAdmin ? "Travel Cards" : "Tracked Travellers"}
          </div>

          <span className="sidebar-count">
            {isAdmin ? travelCards.length : trackedCards.length}
          </span>
        </div>

        {/* How tracking works — regular users only */}
        {!isAdmin && (
          <div className="my-id-card">
            <div className="my-id-label">Track by Travel Card ID</div>
            <div className="my-id-desc">
              Ask the traveller to share their <strong>Travel Card ID</strong> from the mobile app, then add it
              below. You can follow that trip until it ends.
            </div>
          </div>
        )}

        {/* Admin search */}
        {isAdmin && (
          <div className="sidebar-search">
            <svg
              className="sidebar-search-icon"
              width="13"
              height="13"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <circle cx="11" cy="11" r="8" />
              <line
                x1="21"
                y1="21"
                x2="16.65"
                y2="16.65"
              />
            </svg>

            <input
              className="sidebar-search-input"
              placeholder="Search by name or ID..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />

            {search && (
              <button
                className="sidebar-search-clear"
                onClick={() => setSearch("")}
              >
                <svg
                  width="10"
                  height="10"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                >
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            )}
          </div>
        )}

        {/* Manage IDs button */}
        {!isAdmin && (
          <button
            className="sidebar-manage-btn"
            onClick={onManageIds}
          >
            <svg
              width="13"
              height="13"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <line x1="12" y1="5" x2="12" y2="19" />
              <line x1="5" y1="12" x2="19" y2="12" />
            </svg>

            Add travel card ID
          </button>
        )}
      </div>

      <div className="device-list">
        {((isAdmin && adminCardGroups.length === 0) || (!isAdmin && trackedCards.length === 0)) && (
          <div className="empty-state">
            <div className="empty-icon-wrap">
              <svg
                width="28"
                height="28"
                viewBox="0 0 24 24"
                fill="none"
                stroke="#6F8378"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                {isAdmin ? (
                  <>
                    <path d="M5 12.55a11 11 0 0 1 14.08 0" />
                    <path d="M1.42 9a16 16 0 0 1 21.16 0" />
                    <path d="M8.53 16.11a6 6 0 0 1 6.95 0" />
                    <line
                      x1="12"
                      y1="20"
                      x2="12"
                      y2="20.01"
                    />
                  </>
                ) : (
                  <>
                    <rect
                      x="5"
                      y="2"
                      width="14"
                      height="20"
                      rx="2"
                    />
                    <line
                      x1="12"
                      y1="18"
                      x2="12"
                      y2="18.01"
                    />
                  </>
                )}
              </svg>
            </div>

            <div className="empty-label">
              {isAdmin
                ? search
                  ? "No travel cards match your search."
                  : "No travel cards yet."
                : "No travel cards tracked yet."}
            </div>

            {!isAdmin && (
              <div className="empty-sub">
                Add a travel card ID to start tracking
              </div>
            )}
          </div>
        )}

        {isAdmin && adminCardGroups.map(([userId, cards]) => (
          <div className="travel-card-directory" key={userId}>
            <div className="travel-card-directory-user" title={userId}>
              <span className="travel-card-directory-folder">▾</span>
              <span>{cards[0]?.full_name || "Traveller"}</span>
              <code>{shortId(userId)}</code>
              <span className="travel-card-directory-count">{cards.length}</span>
            </div>
            {cards.map((card) => (
              <button
                key={card.id}
                className={`travel-card-directory-item ${selectedCard?.id === card.id ? "selected" : ""}`}
                onClick={() => handleCardSelect(card)}
              >
                <span className="travel-card-directory-icon">▤</span>
                <span className="travel-card-directory-dates">{formatShortDate(card.start_date)} → {formatShortDate(card.end_date)}</span>
                <span className={`travel-card-directory-status ${cardStatus(card)}`}>{cardStatus(card)}</span>
              </button>
            ))}
          </div>
        ))}

        {isAdmin && unregisteredDeviceNames.length > 0 && (
          <div className="unregistered-feeds">
            <div className="unregistered-feeds-title">Location feeds without a travel card</div>
            {unregisteredDeviceNames.map((name) => (
              <DeviceCard
                key={name}
                name={devices[name]?.userId || name}
                displayName={null}
                data={devices[name]}
                selected={name === selected}
                onClick={() => handleSelect(name)}
                safetyStatus={safetyAssessments[name]?.safety_status}
              />
            ))}
          </div>
        )}

        {!isAdmin && trackedCards.map((card) => {
          const device = devices[card.id];
          const phase = tripPhase(card);
          if (device) {
            return (
              <DeviceCard
                key={card.id}
                name={card.id}
                displayName={card.full_name || "Traveller"}
                data={device}
                selected={card.id === selected}
                onClick={() => handleCardSelect(card)}
                safetyStatus={safetyAssessments[card.id]?.safety_status}
              />
            );
          }
          // Tracked, but no location has reached the dashboard yet (trip not started, or the phone has not sent one).
          return (
            <div
              key={card.id}
              className={`device-card ${card.id === selected ? "selected" : ""} offline`}
              onClick={() => handleCardSelect(card)}
            >
              <div className="dc-header">
                <div className="dc-avatar">{(card.full_name || "TR").slice(0, 2).toUpperCase()}</div>
                <div className="dc-info">
                  <div className="dc-name">{card.full_name || "Traveller"}</div>
                  <div className="dc-id-sub">{formatShortDate(card.start_date)} → {formatShortDate(card.end_date)}</div>
                  <div className="dc-time">
                    {phase === "upcoming" ? "Trip has not started yet" : phase === "paused" ? "Tracking paused until the return day" : "Waiting for the first location"}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

    </aside>
  );
}

export function TravelCardDetail({ card, onClose, onMinimize, isAdmin, onDeleteCompletedCard }) {
  const phase = tripPhase(card);
  const isActive = phase === "active";
  const isUpcoming = phase === "upcoming";

  const isPaused = phase === "paused";
  const statusLabel = isActive
    ? "Active"
    : isPaused
    ? "Paused"
    : isUpcoming
    ? "Upcoming"
    : "Completed";

  const statusClass = isActive
    ? "status-active"
    : isPaused
    ? "status-upcoming"
    : isUpcoming
    ? "status-upcoming"
    : "status-done";

  async function deleteCard() {
    if (!window.confirm("Delete this completed travel card? This cannot be undone.")) return;
    const result = await onDeleteCompletedCard?.(card);
    if (result?.error) {
      window.alert(result.error);
      return;
    }
    onClose();
  }

  return (
    <div className="travel-detail">
      <div className="travel-detail-header">
        <div className="travel-detail-title">
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="#1B4332"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M12 22s-8-4.5-8-11.8A8 8 0 0 1 12 2a8 8 0 0 1 8 8.2c0 7.3-8 11.8-8 11.8z" />
            <circle cx="12" cy="10" r="3" />
          </svg>

          Travel Card
        </div>

        <div className="travel-detail-actions">
          <button className="travel-detail-minimize" onClick={onMinimize} title="Minimize travel card" aria-label="Minimize travel card">−</button>
          <button className="travel-detail-close" onClick={onClose} title="Close travel card" aria-label="Close travel card">
          <svg
            width="13"
            height="13"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
          >
            <line x1="18" y1="6" x2="6" y2="18" />
            <line x1="6" y1="6" x2="18" y2="18" />
          </svg>
          </button>
        </div>
      </div>

      <div className="travel-detail-body">
        <div className="td-name-row">
          <div className="td-name">
            {card.full_name}
          </div>

          <span className={`td-status ${statusClass}`}>
            {statusLabel}
          </span>
        </div>

        {card.mobile && (
        <div className="td-mobile">
          <svg
            width="12"
            height="12"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <rect
              x="5"
              y="2"
              width="14"
              height="20"
              rx="2"
            />
            <line
              x1="12"
              y1="18"
              x2="12"
              y2="18.01"
            />
          </svg>

          {card.mobile || ""}
        </div>
        )}

        <DetailSection
          icon="calendar"
          label="Travel Dates"
        >
          {formatDate(card.start_date)} →{" "}
          {formatDate(card.end_date)}
        </DetailSection>

        {(card.transport_mode || card.eta_plan?.total_min != null) && (
          <DetailSection icon="navigation" label="Journey">
            {MODE_LABELS[card.transport_mode] || ""}
            {card.eta_plan?.total_min != null && (
              <div className="td-eta">
                About {formatMinutes(card.eta_plan.total_min)} end to end
                {card.eta_plan.break_min
                  ? ` (${formatMinutes(card.eta_plan.moving_min)} travelling + ${formatMinutes(card.eta_plan.break_min)} planned stops)`
                  : ""}
                {card.eta_plan.overnight_halts ? `, ${card.eta_plan.overnight_halts} overnight halt(s)` : ""}
              </div>
            )}
          </DetailSection>
        )}

        {card.return_date && (
          <DetailSection icon="corner-up-left" label="Return trip">
            {isPaused
              ? `Arrived at the destination. Tracking resumes on ${formatShortDate(card.return_date)}.`
              : `Heading back on ${formatShortDate(card.return_date)}. Tracking pauses at the destination until then.`}
          </DetailSection>
        )}

        {card.places?.length > 0 && (
          <DetailSection
            icon="map-pin"
            label="Destinations"
          >
            <div className="td-places">
              {card.places.map((p, i) => (
                <span
                  key={i}
                  className="td-place-chip"
                >
                  {p}
                </span>
              ))}
            </div>
          </DetailSection>
        )}

        {card.companions?.length > 0 && (
          <DetailSection
            icon="users"
            label="Companions"
          >
            {card.companions.map((c, i) => (
              <div
                key={i}
                className="td-person"
              >
                {c.name}

                {c.phone ? (
                  <span className="td-person-phone">
                    {c.phone}
                  </span>
                ) : null}
              </div>
            ))}
          </DetailSection>
        )}

        {card.emergency_contacts?.length > 0 && (
          <DetailSection
            icon="phone-call"
            label="Emergency Contacts"
          >
            {card.emergency_contacts.map((c, i) => (
              <div
                key={i}
                className="td-person td-emergency"
              >
                {c.name}

                <span className="td-person-phone">
                  {c.phone}
                </span>
              </div>
            ))}
          </DetailSection>
        )}

        {card.document_type && (
          <DetailSection
            icon="file-text"
            label="ID Document"
          >
            {isAdmin ? (
              // Admins can open the uploaded government ID itself. Non-admins
              // never receive document_url (tracked_traveler_info omits it).
              <GovtIdViewer key={card.id} card={card} />
            ) : (
              card.document_type
            )}
          </DetailSection>
        )}
        {isAdmin && statusLabel === "Completed" && (
          <button className="td-delete-card" onClick={deleteCard}>Delete completed travel card</button>
        )}
      </div>
    </div>
  );
}

function DetailSection({ icon, label, children }) {
  const icons = {
    calendar: (
      <>
        <rect
          x="3"
          y="4"
          width="18"
          height="18"
          rx="2"
        />
        <line x1="16" y1="2" x2="16" y2="6" />
        <line x1="8" y1="2" x2="8" y2="6" />
        <line x1="3" y1="10" x2="21" y2="10" />
      </>
    ),

    navigation: (
      <polygon points="3 11 22 2 13 21 11 13 3 11" />
    ),
    "corner-up-left": (
      <>
        <polyline points="9 14 4 9 9 4" />
        <path d="M20 20v-7a4 4 0 0 0-4-4H4" />
      </>
    ),
    "map-pin": (
      <>
        <path d="M12 22s-8-4.5-8-11.8A8 8 0 0 1 12 2a8 8 0 0 1 8 8.2c0 7.3-8 11.8-8 11.8z" />
        <circle cx="12" cy="10" r="3" />
      </>
    ),

    users: (
      <>
        <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
        <circle cx="9" cy="7" r="4" />
        <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
        <path d="M16 3.13a4 4 0 0 1 0 7.75" />
      </>
    ),

    "phone-call": (
      <>
        <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07A19.5 19.5 0 0 1 4.69 12 19.79 19.79 0 0 1 1.61 3.41 2 2 0 0 1 3.6 1h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L7.91 8.4a16 16 0 0 0 6.09 6.09l.97-.97a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
      </>
    ),

    "file-text": (
      <>
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
        <polyline points="14 2 14 8 20 8" />
        <line x1="16" y1="13" x2="8" y2="13" />
        <line x1="16" y1="17" x2="8" y2="17" />
        <polyline points="10 9 9 9 8 9" />
      </>
    ),
  };

  return (
    <div className="td-section">
      <div className="td-section-label">
        <svg
          width="11"
          height="11"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          {icons[icon]}
        </svg>

        {label}
      </div>

      <div className="td-section-content">
        {children}
      </div>
    </div>
  );
}

function formatDate(d) {
  if (!d) return "";

  return new Date(d).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function shortId(id) {
  return id?.length > 16 ? `${id.slice(0, 8)}…${id.slice(-4)}` : id;
}

function formatShortDate(date) {
  return date ? new Date(`${date}T00:00:00`).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "—";
}

const MODE_LABELS = {
  car: "Car / taxi", bike: "Motorbike / scooter", bus: "Bus", train: "Train",
  flight: "Flight", cycle: "Cycle", walk: "On foot",
};

function formatMinutes(min) {
  const m = Math.round(min);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h >= 24) return `${Math.floor(h / 24)} d ${h % 24} h`;
  return m % 60 ? `${h} h ${m % 60} min` : `${h} h`;
}

function cardStatus(card) {
  const phase = tripPhase(card);
  return phase === "unknown" ? "completed" : phase;
}
