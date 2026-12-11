package admin

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"time"

	"github.com/ahmedselimmansor-ctrl/ai-workspace-all-in-one/backend/internal/billing"
	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"golang.org/x/sync/errgroup"
)

// ─── shared small types ──────────────────────────────────────────────────────

type trendPoint struct {
	Date   string `json:"date"`
	Count  int64  `json:"count,omitempty"`
	Amount int64  `json:"amountMinor,omitempty"`
}

type opCredits struct {
	Operation string `json:"operation"`
	Credits   int64  `json:"credits"`
	Count     int64  `json:"count,omitempty"`
}

// zeroFillDays builds a zero-filled, chronologically-ordered slice of the last
// `days` calendar days (UTC, oldest→newest) and overlays whatever the DB
// returned (keyed by "YYYY-MM-DD"). Doing the fill in Go keeps the SQL simple
// and guarantees every day is present even when no rows exist for it.
func zeroFillDays(days int, counts map[string]int64, amounts map[string]int64) []trendPoint {
	out := make([]trendPoint, 0, days)
	now := time.Now().UTC()
	start := now.AddDate(0, 0, -(days - 1))
	for i := 0; i < days; i++ {
		d := start.AddDate(0, 0, i).Format("2006-01-02")
		out = append(out, trendPoint{Date: d, Count: counts[d], Amount: amounts[d]})
	}
	return out
}

// scanDayCounts reads (day::date::text, bigint) rows into a map.
func scanDayCounts(ctx context.Context, h *Handler, q string, args ...any) (map[string]int64, error) {
	rows, err := h.db.Pool.Query(ctx, q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	m := map[string]int64{}
	for rows.Next() {
		var day string
		var n int64
		if err := rows.Scan(&day, &n); err != nil {
			return nil, err
		}
		m[day] = n
	}
	return m, rows.Err()
}

// ─── GET /api/admin/overview ─────────────────────────────────────────────────

func (h *Handler) Overview(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()

	type usersBlock struct {
		Total    int64 `json:"total"`
		Admins   int64 `json:"admins"`
		NonAdmin int64 `json:"nonAdmin"`
		New      int64 `json:"newToday"`
		New7d    int64 `json:"new7d"`
		New30d   int64 `json:"new30d"`
	}
	// revenueByCurrency holds truthful per-currency money totals. EGP piasters and
	// USD cents are NEVER summed into one number — each currency is its own row.
	type revenueByCurrency struct {
		Currency      string `json:"currency"`
		PaidMinor     int64  `json:"paidMinor"`
		RefundedMinor int64  `json:"refundedMinor"`
		FailedMinor   int64  `json:"failedMinor"`
		NetMinor      int64  `json:"netMinor"` // paid - refunded
	}
	type revenueBlock struct {
		TotalPaidMinor int64  `json:"totalPaidMinor"`
		PaidCount      int64  `json:"paidCount"`
		PendingCount   int64  `json:"pendingCount"`
		FailedCount    int64  `json:"failedCount"`
		RefundedCount  int64  `json:"refundedCount"`
		// UsersOnPaidPlans is a HEADCOUNT of non-free users, NOT revenue. It was
		// previously (mis)labelled "MRR"; the real per-currency money lives in
		// ByCurrency below.
		UsersOnPaidPlans int64               `json:"usersOnPaidPlans"`
		Currency         string              `json:"currency"`
		ByCurrency       []revenueByCurrency `json:"byCurrency"`
	}
	type planCount struct {
		Plan  string `json:"plan"`
		Count int64  `json:"count"`
	}
	type contentBlock struct {
		Chats         int64 `json:"chats"`
		Messages      int64 `json:"messages"`
		Images        int64 `json:"images"`
		Videos        int64 `json:"videos"`
		Presentations int64 `json:"presentations"`
		Projects      int64 `json:"projects"`
		AgentRuns     int64 `json:"agentRuns"`
		Connectors    int64 `json:"connectors"`
	}

	// All of the reads below are independent (only the paid-plan headcount and
	// per-currency rows are folded into rb after g.Wait(), computed inside their
	// own closures). Run them concurrently and write each result into its own
	// pre-declared var so there are no shared-map writes / data races. errgroup
	// short-circuits on the first non-nil error, preserving the prior
	// "first error -> 500" behavior. Wall time drops from the sum of every
	// query to roughly the slowest one.
	var (
		ub               usersBlock
		rb               revenueBlock
		plans            = []planCount{}
		usersOnPaidPlans int64
		revByCurrency    = []revenueByCurrency{}
		activeSessions   int64
		cb               contentBlock
		creditsThisMonth int64
		byOp             = []opCredits{}
		signupCounts     map[string]int64
		revenueAmounts   map[string]int64
		usageCredits     map[string]int64
		subCounts        map[string]int64
		mediaCounts      map[string]int64
		sessionCounts    map[string]int64
		recentSignups    []recentSignup
		recentPayments   []recentPayment
	)

	g, gctx := errgroup.WithContext(ctx)
	g.SetLimit(6)

	g.Go(func() error {
		// NonAdmin is the conversion-rate denominator: real (non-staff) users, so
		// admins/owner accounts don't dilute the paid-conversion percentage.
		return h.db.Pool.QueryRow(gctx, `
			SELECT
				(SELECT COUNT(*) FROM users),
				(SELECT COUNT(*) FROM users WHERE is_admin),
				(SELECT COUNT(*) FROM users WHERE NOT is_admin),
				(SELECT COUNT(*) FROM users WHERE created_at >= date_trunc('day', now())),
				(SELECT COUNT(*) FROM users WHERE created_at >= now() - interval '7 days'),
				(SELECT COUNT(*) FROM users WHERE created_at >= now() - interval '30 days')
		`).Scan(&ub.Total, &ub.Admins, &ub.NonAdmin, &ub.New, &ub.New7d, &ub.New30d)
	})

	// Revenue: payment status counts + total paid. Currency: most common
	// currency among paid payments (fallback USD).
	g.Go(func() error {
		var currency *string
		if err := h.db.Pool.QueryRow(gctx, `
			SELECT
				COALESCE(SUM(amount_minor) FILTER (WHERE status = 'paid'), 0),
				COUNT(*) FILTER (WHERE status = 'paid'),
				COUNT(*) FILTER (WHERE status = 'pending'),
				COUNT(*) FILTER (WHERE status = 'failed'),
				COUNT(*) FILTER (WHERE status = 'refunded'),
				(SELECT currency FROM payments WHERE status = 'paid'
				   GROUP BY currency ORDER BY COUNT(*) DESC LIMIT 1)
			FROM payments
		`).Scan(&rb.TotalPaidMinor, &rb.PaidCount, &rb.PendingCount, &rb.FailedCount, &rb.RefundedCount, &currency); err != nil {
			return err
		}
		if currency != nil {
			rb.Currency = *currency
		} else {
			rb.Currency = "USD"
		}
		return nil
	})

	// Per-currency money totals. EGP piasters and USD cents live in the SAME
	// amount_minor column but are DIFFERENT units, so they must never be summed
	// together — GROUP BY currency keeps each honest. Net = paid - refunded.
	g.Go(func() error {
		curRows, err := h.db.Pool.Query(gctx, `
			SELECT currency,
				COALESCE(SUM(amount_minor) FILTER (WHERE status = 'paid'), 0),
				COALESCE(SUM(amount_minor) FILTER (WHERE status = 'refunded'), 0),
				COALESCE(SUM(amount_minor) FILTER (WHERE status = 'failed'), 0)
			FROM payments
			GROUP BY currency
			ORDER BY SUM(amount_minor) FILTER (WHERE status = 'paid') DESC NULLS LAST
		`)
		if err != nil {
			return err
		}
		defer curRows.Close()
		for curRows.Next() {
			var c revenueByCurrency
			if err := curRows.Scan(&c.Currency, &c.PaidMinor, &c.RefundedMinor, &c.FailedMinor); err != nil {
				return err
			}
			c.NetMinor = c.PaidMinor - c.RefundedMinor
			revByCurrency = append(revByCurrency, c)
		}
		return curRows.Err()
	})

	// Plan distribution over ALL users (incl. free) — also drives MRR.
	g.Go(func() error {
		planRows, err := h.db.Pool.Query(gctx, `SELECT plan, COUNT(*) FROM users GROUP BY plan`)
		if err != nil {
			return err
		}
		defer planRows.Close()
		for planRows.Next() {
			var pc planCount
			if err := planRows.Scan(&pc.Plan, &pc.Count); err != nil {
				return err
			}
			plans = append(plans, pc)
			// usersOnPaidPlans = HEADCOUNT of non-free users (NOT revenue — a plan
			// headcount × sticker price is not MRR: it ignores currency, refunds,
			// comps and annual terms). Accumulate into a local var (not rb) to avoid
			// concurrently writing rb from two closures; folded in after g.Wait().
			if pc.Plan != "free" {
				usersOnPaidPlans += pc.Count
			}
		}
		return planRows.Err()
	})

	g.Go(func() error {
		return h.db.Pool.QueryRow(gctx, `SELECT COUNT(*) FROM sessions WHERE expires_at > now()`).Scan(&activeSessions)
	})

	// Content counts.
	g.Go(func() error {
		return h.db.Pool.QueryRow(gctx, `
			SELECT
				(SELECT COUNT(*) FROM chats),
				(SELECT COUNT(*) FROM chat_messages),
				(SELECT COUNT(*) FROM media_assets WHERE kind = 'image'),
				(SELECT COUNT(*) FROM media_assets WHERE kind = 'video'),
				(SELECT COUNT(*) FROM presentations),
				(SELECT COUNT(*) FROM projects),
				(SELECT COUNT(*) FROM agent_runs)
		`).Scan(&cb.Chats, &cb.Messages, &cb.Images, &cb.Videos, &cb.Presentations, &cb.Projects, &cb.AgentRuns)
	})

	// Usage this month. Match the Usage breakdown filters (exclude admin_grant
	// adjustments and count only positive real usage) so an admin credit grant no
	// longer SUBTRACTS from — and visibly drops — the headline KPI.
	g.Go(func() error {
		return h.db.Pool.QueryRow(gctx, `
			SELECT COALESCE(SUM(credits), 0) FROM usage_ledger
			WHERE created_at >= date_trunc('month', now())
			  AND operation <> 'admin_grant' AND credits > 0
		`).Scan(&creditsThisMonth)
	})

	// Usage by operation.
	g.Go(func() error {
		byOpRows, err := h.db.Pool.Query(gctx, `
			SELECT operation, COALESCE(SUM(credits), 0) FROM usage_ledger
			WHERE created_at >= date_trunc('month', now())
			GROUP BY operation ORDER BY SUM(credits) DESC
		`)
		if err != nil {
			return err
		}
		defer byOpRows.Close()
		for byOpRows.Next() {
			var o opCredits
			if err := byOpRows.Scan(&o.Operation, &o.Credits); err != nil {
				return err
			}
			byOp = append(byOp, o)
		}
		return byOpRows.Err()
	})

	// Trends (30 days, zero-filled in Go).
	g.Go(func() error {
		var err error
		signupCounts, err = scanDayCounts(gctx, h, `
			SELECT to_char(date_trunc('day', created_at), 'YYYY-MM-DD'), COUNT(*)
			FROM users WHERE created_at >= now() - interval '30 days'
			GROUP BY 1
		`)
		return err
	})
	g.Go(func() error {
		var err error
		revenueAmounts, err = scanDayCounts(gctx, h, `
			SELECT to_char(date_trunc('day', created_at), 'YYYY-MM-DD'), COALESCE(SUM(amount_minor), 0)
			FROM payments WHERE status = 'paid' AND created_at >= now() - interval '30 days'
			GROUP BY 1
		`)
		return err
	})
	g.Go(func() error {
		var err error
		usageCredits, err = scanDayCounts(gctx, h, `
			SELECT to_char(date_trunc('day', created_at), 'YYYY-MM-DD'), COALESCE(SUM(credits), 0)
			FROM usage_ledger WHERE created_at >= now() - interval '30 days'
			GROUP BY 1
		`)
		return err
	})
	// New paid subscriptions per day (a paid payment == a subscription event).
	g.Go(func() error {
		var err error
		subCounts, err = scanDayCounts(gctx, h, `
			SELECT to_char(date_trunc('day', created_at), 'YYYY-MM-DD'), COUNT(*)
			FROM payments WHERE status = 'paid' AND created_at >= now() - interval '30 days'
			GROUP BY 1
		`)
		return err
	})
	// Media generations per day.
	g.Go(func() error {
		var err error
		mediaCounts, err = scanDayCounts(gctx, h, `
			SELECT to_char(date_trunc('day', created_at), 'YYYY-MM-DD'), COUNT(*)
			FROM media_assets WHERE created_at >= now() - interval '30 days'
			GROUP BY 1
		`)
		return err
	})
	// Sessions (logins) started per day.
	g.Go(func() error {
		var err error
		sessionCounts, err = scanDayCounts(gctx, h, `
			SELECT to_char(date_trunc('day', created_at), 'YYYY-MM-DD'), COUNT(*)
			FROM sessions WHERE created_at >= now() - interval '30 days'
			GROUP BY 1
		`)
		return err
	})

	// Recent signups (newest 8).
	g.Go(func() error {
		var err error
		recentSignups, err = h.queryRecentSignups(gctx)
		return err
	})
	g.Go(func() error {
		var err error
		recentPayments, err = h.queryRecentPayments(gctx)
		return err
	})

	if err := g.Wait(); err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	rb.UsersOnPaidPlans = usersOnPaidPlans
	rb.ByCurrency = revByCurrency

	signupTrend := zeroFillDays(30, signupCounts, nil)
	revenueTrend := zeroFillDays(30, nil, revenueAmounts)
	usageTrend := zeroFillDays(30, usageCredits, nil)
	subTrend := zeroFillDays(30, subCounts, nil)
	mediaTrend := zeroFillDays(30, mediaCounts, nil)
	sessionTrend := zeroFillDays(30, sessionCounts, nil)

	writeJSON(w, 200, map[string]any{
		"users":   ub,
		"revenue": rb,
		"sessions": map[string]any{
			"active": activeSessions,
		},
		"plans":   plans,
		"content": cb,
		"usage": map[string]any{
			"creditsThisMonth": creditsThisMonth,
			"byOperation":      byOp,
		},
		"signupTrend":    signupTrend,
		"revenueTrend":   revenueTrend,
		"usageTrend":     usageTrend,
		"subTrend":       subTrend,
		"mediaTrend":     mediaTrend,
		"sessionTrend":   sessionTrend,
		"recentSignups":  recentSignups,
		"recentPayments": recentPayments,
	})
}

type recentSignup struct {
	ID        string `json:"id"`
	Email     string `json:"email"`
	Plan      string `json:"plan"`
	CreatedAt string `json:"createdAt"`
}

func (h *Handler) queryRecentSignups(ctx context.Context) ([]recentSignup, error) {
	rows, err := h.db.Pool.Query(ctx, `
		SELECT id::text, email, plan, created_at::text
		FROM users ORDER BY created_at DESC LIMIT 8
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []recentSignup{}
	for rows.Next() {
		var s recentSignup
		if err := rows.Scan(&s.ID, &s.Email, &s.Plan, &s.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, s)
	}
	return out, rows.Err()
}

type recentPayment struct {
	ID          string `json:"id"`
	UserEmail   string `json:"userEmail"`
	PlanID      string `json:"planId"`
	AmountMinor int64  `json:"amountMinor"`
	Currency    string `json:"currency"`
	Status      string `json:"status"`
	CreatedAt   string `json:"createdAt"`
}

func (h *Handler) queryRecentPayments(ctx context.Context) ([]recentPayment, error) {
	rows, err := h.db.Pool.Query(ctx, `
		SELECT p.id::text, COALESCE(u.email, ''), p.plan_id, p.amount_minor, p.currency, p.status, p.created_at::text
		FROM payments p LEFT JOIN users u ON u.id = p.user_id
		ORDER BY p.created_at DESC LIMIT 8
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []recentPayment{}
	for rows.Next() {
		var p recentPayment
		if err := rows.Scan(&p.ID, &p.UserEmail, &p.PlanID, &p.AmountMinor, &p.Currency, &p.Status, &p.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, p)
	}
	return out, rows.Err()
}

// ─── GET /api/admin/users/{id}/detail ────────────────────────────────────────

func (h *Handler) UserDetail(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := chi.URLParam(r, "id")

	type userDetail struct {
		ID            string  `json:"id"`
		Email         string  `json:"email"`
		DisplayName   string  `json:"displayName"`
		Plan          string  `json:"plan"`
		IsAdmin       bool    `json:"isAdmin"`
		CreatedAt     string  `json:"createdAt"`
		EmailVerified bool    `json:"emailVerified"`
		MFAEnabled    bool    `json:"mfaEnabled"`
		LastActiveAt  *string `json:"lastActiveAt"`
	}
	var u userDetail
	// lastActiveAt is derived from the newest session created_at (there is no
	// dedicated last-active column on users).
	err := h.db.Pool.QueryRow(ctx, `
		SELECT u.id::text, u.email, COALESCE(u.display_name, ''), u.plan, u.is_admin, u.created_at::text,
		       (u.email_verified_at IS NOT NULL), (u.totp_enabled_at IS NOT NULL),
		       (SELECT MAX(created_at)::text FROM sessions WHERE user_id = u.id)
		FROM users u WHERE u.id = $1
	`, id).Scan(&u.ID, &u.Email, &u.DisplayName, &u.Plan, &u.IsAdmin, &u.CreatedAt, &u.EmailVerified, &u.MFAEnabled, &u.LastActiveAt)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			writeErr(w, 404, "user not found")
			return
		}
		writeErr(w, 500, err.Error())
		return
	}

	// Usage: this-month, lifetime total, by-operation (lifetime).
	type usageBlock struct {
		CreditsThisMonth int64       `json:"creditsThisMonth"`
		Total            int64       `json:"total"`
		ByOperation      []opCredits `json:"byOperation"`
	}
	var usage usageBlock
	if err := h.db.Pool.QueryRow(ctx, `
		SELECT
			COALESCE(SUM(credits) FILTER (WHERE created_at >= date_trunc('month', now())), 0),
			COALESCE(SUM(credits), 0)
		FROM usage_ledger WHERE user_id = $1
	`, id).Scan(&usage.CreditsThisMonth, &usage.Total); err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	opRows, err := h.db.Pool.Query(ctx, `
		SELECT operation, COALESCE(SUM(credits), 0), COUNT(*)
		FROM usage_ledger WHERE user_id = $1
		GROUP BY operation ORDER BY SUM(credits) DESC
	`, id)
	if err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	usage.ByOperation = []opCredits{}
	for opRows.Next() {
		var o opCredits
		if err := opRows.Scan(&o.Operation, &o.Credits, &o.Count); err != nil {
			opRows.Close()
			writeErr(w, 500, err.Error())
			return
		}
		usage.ByOperation = append(usage.ByOperation, o)
	}
	opRows.Close()
	if err := opRows.Err(); err != nil {
		writeErr(w, 500, err.Error())
		return
	}

	type contentBlock struct {
		Chats         int64 `json:"chats"`
		Images        int64 `json:"images"`
		Videos        int64 `json:"videos"`
		Presentations int64 `json:"presentations"`
		Projects      int64 `json:"projects"`
		AgentRuns     int64 `json:"agentRuns"`
		Connectors    int64 `json:"connectors"`
	}
	var content contentBlock
	if err := h.db.Pool.QueryRow(ctx, `
		SELECT
			(SELECT COUNT(*) FROM chats WHERE user_id = $1),
			(SELECT COUNT(*) FROM media_assets WHERE user_id = $1 AND kind = 'image'),
			(SELECT COUNT(*) FROM media_assets WHERE user_id = $1 AND kind = 'video'),
			(SELECT COUNT(*) FROM presentations WHERE user_id = $1),
			(SELECT COUNT(*) FROM projects WHERE user_id = $1),
			(SELECT COUNT(*) FROM agent_runs WHERE user_id = $1)
	`, id).Scan(&content.Chats, &content.Images, &content.Videos, &content.Presentations, &content.Projects, &content.AgentRuns); err != nil {
		writeErr(w, 500, err.Error())
		return
	}

	// Sessions.
	type sessRow struct {
		ID        string `json:"id"`
		IP        string `json:"ip"`
		UserAgent string `json:"userAgent"`
		CreatedAt string `json:"createdAt"`
		ExpiresAt string `json:"expiresAt"`
	}
	sessRows, err := h.db.Pool.Query(ctx, `
		SELECT id::text, COALESCE(ip, ''), COALESCE(user_agent, ''), created_at::text, expires_at::text
		FROM sessions WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50
	`, id)
	if err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	sessions := []sessRow{}
	for sessRows.Next() {
		var s sessRow
		if err := sessRows.Scan(&s.ID, &s.IP, &s.UserAgent, &s.CreatedAt, &s.ExpiresAt); err != nil {
			sessRows.Close()
			writeErr(w, 500, err.Error())
			return
		}
		sessions = append(sessions, s)
	}
	sessRows.Close()
	if err := sessRows.Err(); err != nil {
		writeErr(w, 500, err.Error())
		return
	}

	// Payments.
	type payRow struct {
		ID          string `json:"id"`
		PlanID      string `json:"planId"`
		AmountMinor int64  `json:"amountMinor"`
		Currency    string `json:"currency"`
		Status      string `json:"status"`
		CreatedAt   string `json:"createdAt"`
	}
	payRows, err := h.db.Pool.Query(ctx, `
		SELECT id::text, plan_id, amount_minor, currency, status, created_at::text
		FROM payments WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50
	`, id)
	if err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	payments := []payRow{}
	for payRows.Next() {
		var p payRow
		if err := payRows.Scan(&p.ID, &p.PlanID, &p.AmountMinor, &p.Currency, &p.Status, &p.CreatedAt); err != nil {
			payRows.Close()
			writeErr(w, 500, err.Error())
			return
		}
		payments = append(payments, p)
	}
	payRows.Close()
	if err := payRows.Err(); err != nil {
		writeErr(w, 500, err.Error())
		return
	}

	// Recent activity from audit_log (target OR actor = this user).
	type activityRow struct {
		Action    string          `json:"action"`
		Details   json.RawMessage `json:"details"`
		IP        string          `json:"ip"`
		CreatedAt string          `json:"createdAt"`
	}
	actRows, err := h.db.Pool.Query(ctx, `
		SELECT action, COALESCE(details, 'null'::jsonb), COALESCE(ip, ''), created_at::text
		FROM audit_log WHERE target_id = $1 OR actor_id = $1
		ORDER BY created_at DESC LIMIT 20
	`, id)
	if err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	activity := []activityRow{}
	for actRows.Next() {
		var a activityRow
		if err := actRows.Scan(&a.Action, &a.Details, &a.IP, &a.CreatedAt); err != nil {
			actRows.Close()
			writeErr(w, 500, err.Error())
			return
		}
		activity = append(activity, a)
	}
	actRows.Close()
	if err := actRows.Err(); err != nil {
		writeErr(w, 500, err.Error())
		return
	}

	writeJSON(w, 200, map[string]any{
		"user":           u,
		"usage":          usage,
		"content":        content,
		"sessions":       sessions,
		"payments":       payments,
		"recentActivity": activity,
	})
}

// ─── POST /api/admin/users/{id}/credits ──────────────────────────────────────

func (h *Handler) GrantCredits(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := chi.URLParam(r, "id")
	r.Body = http.MaxBytesReader(w, r.Body, 64<<10)
	var body struct {
		Credits int    `json:"credits"`
		Note    string `json:"note"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeErr(w, 400, "invalid json")
		return
	}
	// Guard: reject a no-op zero adjustment, and cap the magnitude on BOTH sides
	// so the value (stored as an int32 credits column) can never overflow. The
	// sign convention is preserved exactly (grant N -> store -N so `used` drops;
	// deduct N -> store +N so `used` rises) — this only narrows the accepted range.
	if body.Credits == 0 {
		writeErr(w, 400, "credits must be non-zero")
		return
	}
	if body.Credits < -100000 || body.Credits > 100000 {
		writeErr(w, 400, "credits magnitude out of range (-100000..100000)")
		return
	}

	// Verify the user exists so we don't insert orphan ledger rows.
	var exists bool
	if err := h.db.Pool.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM users WHERE id = $1)`, id).Scan(&exists); err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	if !exists {
		writeErr(w, 404, "user not found")
		return
	}

	// Usage model: "used this month = SUM(credits)". To GRANT N credits we
	// insert a NEGATIVE ledger row (-N) so the running monthly total drops,
	// freeing N credits for the user. The admin note goes in the dedicated `note`
	// column (not `model`, which is reserved for real model ids) so the Usage
	// panels' model breakdown never shows a phantom note-as-model row.
	var noteArg any
	if body.Note != "" {
		noteArg = body.Note
	}
	var ledgerID string
	if err := h.db.Pool.QueryRow(ctx, `
		INSERT INTO usage_ledger (user_id, operation, credits, note)
		VALUES ($1, 'admin_grant', $2, $3)
		RETURNING id::text
	`, id, -body.Credits, noteArg).Scan(&ledgerID); err != nil {
		writeErr(w, 500, err.Error())
		return
	}

	h.audit.Record(ctx, r, actorID(r), id, "admin.user.credits", map[string]any{
		"credits":  body.Credits,
		"note":     body.Note,
		"ledgerId": ledgerID,
		"actorId":  actorID(r),
	})
	writeJSON(w, 200, map[string]bool{"ok": true})
}

// ─── GET /api/admin/audit ────────────────────────────────────────────────────

func (h *Handler) Audit(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	limit := parseLimit(r, 50, 500)
	offset := parseOffset(r)

	args := []any{limit, offset}
	where := []string{}
	if action := r.URL.Query().Get("action"); action != "" {
		args = append(args, action)
		where = append(where, "a.action = $"+strconv.Itoa(len(args)))
	}
	if q := r.URL.Query().Get("q"); q != "" {
		args = append(args, "%"+q+"%")
		n := strconv.Itoa(len(args))
		where = append(where, "(actor.email ILIKE $"+n+" OR target.email ILIKE $"+n+")")
	}
	whereSQL := ""
	if len(where) > 0 {
		whereSQL = "WHERE " + join(where, " AND ")
	}

	rows, err := h.db.Pool.Query(ctx, `
		SELECT a.id, COALESCE(a.actor_id::text, ''), COALESCE(actor.email, ''),
		       COALESCE(a.target_id::text, ''), COALESCE(target.email, ''),
		       a.action, COALESCE(a.details, 'null'::jsonb),
		       COALESCE(a.ip, ''), COALESCE(a.user_agent, ''), a.created_at::text
		FROM audit_log a
		LEFT JOIN users actor ON actor.id = a.actor_id
		LEFT JOIN users target ON target.id = a.target_id
		`+whereSQL+`
		ORDER BY a.created_at DESC LIMIT $1 OFFSET $2
	`, args...)
	if err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	defer rows.Close()

	type event struct {
		ID          int64           `json:"id"`
		ActorID     string          `json:"actorId"`
		ActorEmail  string          `json:"actorEmail"`
		TargetID    string          `json:"targetId"`
		TargetEmail string          `json:"targetEmail"`
		Action      string          `json:"action"`
		Details     json.RawMessage `json:"details"`
		IP          string          `json:"ip"`
		UserAgent   string          `json:"userAgent"`
		CreatedAt   string          `json:"createdAt"`
	}
	out := []event{}
	for rows.Next() {
		var e event
		if err := rows.Scan(&e.ID, &e.ActorID, &e.ActorEmail, &e.TargetID, &e.TargetEmail,
			&e.Action, &e.Details, &e.IP, &e.UserAgent, &e.CreatedAt); err != nil {
			writeErr(w, 500, err.Error())
			return
		}
		out = append(out, e)
	}
	if err := rows.Err(); err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	writeJSON(w, 200, map[string]any{"events": out, "limit": limit, "offset": offset})
}

// ─── GET /api/admin/usage ────────────────────────────────────────────────────

func (h *Handler) Usage(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	days, _ := strconv.Atoi(r.URL.Query().Get("days"))
	if days <= 0 {
		days = 30
	}
	if days > 365 {
		days = 365
	}
	since := time.Now().UTC().AddDate(0, 0, -(days - 1)).Format("2006-01-02")

	// Trend: per-day credits + operation count, zero-filled.
	type usageDay struct {
		Date       string `json:"date"`
		Credits    int64  `json:"credits"`
		Operations int64  `json:"operations"`
	}
	trendRows, err := h.db.Pool.Query(ctx, `
		SELECT to_char(date_trunc('day', created_at), 'YYYY-MM-DD'), COALESCE(SUM(credits), 0), COUNT(*)
		FROM usage_ledger WHERE created_at >= $1::date
		GROUP BY 1
	`, since)
	if err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	creditsByDay := map[string]int64{}
	opsByDay := map[string]int64{}
	for trendRows.Next() {
		var d string
		var c, o int64
		if err := trendRows.Scan(&d, &c, &o); err != nil {
			trendRows.Close()
			writeErr(w, 500, err.Error())
			return
		}
		creditsByDay[d] = c
		opsByDay[d] = o
	}
	trendRows.Close()
	if err := trendRows.Err(); err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	trend := make([]usageDay, 0, days)
	start := time.Now().UTC().AddDate(0, 0, -(days - 1))
	for i := 0; i < days; i++ {
		d := start.AddDate(0, 0, i).Format("2006-01-02")
		trend = append(trend, usageDay{Date: d, Credits: creditsByDay[d], Operations: opsByDay[d]})
	}

	// By operation — exclude admin adjustments (admin_grant inserts a negative
	// ledger row whose `model` column carries the note, not a real model) so the
	// breakdown lists only real positive usage. Totals below still net them.
	byOperation, err := h.scanOpCredits(ctx, `
		SELECT operation, COALESCE(SUM(credits), 0), COUNT(*)
		FROM usage_ledger
		WHERE created_at >= $1::date AND operation <> 'admin_grant' AND credits > 0
		GROUP BY operation ORDER BY SUM(credits) DESC
	`, since)
	if err != nil {
		writeErr(w, 500, err.Error())
		return
	}

	// By model (top 12 by credits). Exclude rows with no real model and admin
	// adjustments so a phantom '—'/-1 row never appears.
	modelRows, err := h.db.Pool.Query(ctx, `
		SELECT model, COALESCE(SUM(credits), 0), COUNT(*)
		FROM usage_ledger
		WHERE created_at >= $1::date
		  AND model IS NOT NULL AND model <> ''
		  AND operation <> 'admin_grant' AND credits > 0
		GROUP BY model ORDER BY SUM(credits) DESC LIMIT 12
	`, since)
	if err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	type modelCredits struct {
		Model   string `json:"model"`
		Credits int64  `json:"credits"`
		Count   int64  `json:"count"`
	}
	byModel := []modelCredits{}
	for modelRows.Next() {
		var m modelCredits
		if err := modelRows.Scan(&m.Model, &m.Credits, &m.Count); err != nil {
			modelRows.Close()
			writeErr(w, 500, err.Error())
			return
		}
		byModel = append(byModel, m)
	}
	modelRows.Close()
	if err := modelRows.Err(); err != nil {
		writeErr(w, 500, err.Error())
		return
	}

	// Top users by credits in the window. Filter to real positive usage (same as
	// the byOperation/byModel donuts and the totals below) so a user who received
	// an admin_grant (negative row) isn't pushed down the ranking and refund rows
	// don't distort the spend attribution.
	topRows, err := h.db.Pool.Query(ctx, `
		SELECT ul.user_id::text, COALESCE(u.email, ''), COALESCE(SUM(ul.credits), 0) AS c
		FROM usage_ledger ul LEFT JOIN users u ON u.id = ul.user_id
		WHERE ul.created_at >= $1::date
		  AND ul.operation <> 'admin_grant' AND ul.credits > 0
		GROUP BY ul.user_id, u.email ORDER BY c DESC LIMIT 10
	`, since)
	if err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	type topUser struct {
		UserID  string `json:"userId"`
		Email   string `json:"email"`
		Credits int64  `json:"credits"`
	}
	topUsers := []topUser{}
	for topRows.Next() {
		var t topUser
		if err := topRows.Scan(&t.UserID, &t.Email, &t.Credits); err != nil {
			topRows.Close()
			writeErr(w, 500, err.Error())
			return
		}
		topUsers = append(topUsers, t)
	}
	topRows.Close()
	if err := topRows.Err(); err != nil {
		writeErr(w, 500, err.Error())
		return
	}

	// Totals — filter to real positive usage (exclude admin_grant adjustments and
	// refund/negative rows) so these match the byOperation/byModel donuts and the
	// top-users ranking below. Previously the unfiltered SUM/COUNT netted grants
	// and refunds in, inflating "Total operations" and skewing "Avg credits/op".
	var totalCredits, totalOps int64
	if err := h.db.Pool.QueryRow(ctx, `
		SELECT
			COALESCE(SUM(credits) FILTER (WHERE operation <> 'admin_grant' AND credits > 0), 0),
			COUNT(*)               FILTER (WHERE operation <> 'admin_grant' AND credits > 0)
		FROM usage_ledger WHERE created_at >= $1::date
	`, since).Scan(&totalCredits, &totalOps); err != nil {
		writeErr(w, 500, err.Error())
		return
	}

	// Est. upstream cost: 1 credit ≈ 1 cent of upstream API spend (see billing.go
	// opCost peg). This is an ESTIMATE for capacity/margin sanity, not an invoice.
	costUsdMinor := totalCredits

	writeJSON(w, 200, map[string]any{
		"trend":           trend,
		"byOperation":     byOperation,
		"byModel":         byModel,
		"topUsers":        topUsers,
		"totalCredits":    totalCredits,
		"totalOps":        totalOps,
		"estCostUsdMinor": costUsdMinor,
	})
}

func (h *Handler) scanOpCredits(ctx context.Context, q string, args ...any) ([]opCredits, error) {
	rows, err := h.db.Pool.Query(ctx, q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []opCredits{}
	for rows.Next() {
		var o opCredits
		if err := rows.Scan(&o.Operation, &o.Credits, &o.Count); err != nil {
			return nil, err
		}
		out = append(out, o)
	}
	return out, rows.Err()
}

// ─── GET /api/admin/content ──────────────────────────────────────────────────

func (h *Handler) Content(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()

	type counts struct {
		Chats         int64 `json:"chats"`
		Images        int64 `json:"images"`
		Videos        int64 `json:"videos"`
		Presentations int64 `json:"presentations"`
		Projects      int64 `json:"projects"`
		AgentRuns     int64 `json:"agentRuns"`
	}
	var c counts
	if err := h.db.Pool.QueryRow(ctx, `
		SELECT
			(SELECT COUNT(*) FROM chats),
			(SELECT COUNT(*) FROM media_assets WHERE kind = 'image'),
			(SELECT COUNT(*) FROM media_assets WHERE kind = 'video'),
			(SELECT COUNT(*) FROM presentations),
			(SELECT COUNT(*) FROM projects),
			(SELECT COUNT(*) FROM agent_runs)
	`).Scan(&c.Chats, &c.Images, &c.Videos, &c.Presentations, &c.Projects, &c.AgentRuns); err != nil {
		writeErr(w, 500, err.Error())
		return
	}

	// Recent media (newest 12).
	type mediaRow struct {
		ID        string `json:"id"`
		UserEmail string `json:"userEmail"`
		Kind      string `json:"kind"`
		Model     string `json:"model"`
		Prompt    string `json:"prompt"`
		Status    string `json:"status"`
		SizeBytes int64  `json:"sizeBytes"`
		CreatedAt string `json:"createdAt"`
	}
	mediaRows, err := h.db.Pool.Query(ctx, `
		SELECT m.id::text, COALESCE(u.email, ''), m.kind, m.model, m.prompt, m.status, m.size_bytes, m.created_at::text
		FROM media_assets m LEFT JOIN users u ON u.id = m.user_id
		ORDER BY m.created_at DESC LIMIT 12
	`)
	if err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	media := []mediaRow{}
	for mediaRows.Next() {
		var m mediaRow
		if err := mediaRows.Scan(&m.ID, &m.UserEmail, &m.Kind, &m.Model, &m.Prompt, &m.Status, &m.SizeBytes, &m.CreatedAt); err != nil {
			mediaRows.Close()
			writeErr(w, 500, err.Error())
			return
		}
		media = append(media, m)
	}
	mediaRows.Close()
	if err := mediaRows.Err(); err != nil {
		writeErr(w, 500, err.Error())
		return
	}

	// Recent presentations (newest 12). slides = jsonb_array_length(slides).
	type presRow struct {
		ID        string `json:"id"`
		UserEmail string `json:"userEmail"`
		Title     string `json:"title"`
		Theme     string `json:"theme"`
		Locale    string `json:"locale"`
		Slides    int    `json:"slides"`
		CreatedAt string `json:"createdAt"`
	}
	presRows, err := h.db.Pool.Query(ctx, `
		SELECT p.id::text, COALESCE(u.email, ''), p.title, p.theme, p.locale,
		       COALESCE(jsonb_array_length(p.slides), 0), p.created_at::text
		FROM presentations p LEFT JOIN users u ON u.id = p.user_id
		ORDER BY p.created_at DESC LIMIT 12
	`)
	if err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	presentations := []presRow{}
	for presRows.Next() {
		var p presRow
		if err := presRows.Scan(&p.ID, &p.UserEmail, &p.Title, &p.Theme, &p.Locale, &p.Slides, &p.CreatedAt); err != nil {
			presRows.Close()
			writeErr(w, 500, err.Error())
			return
		}
		presentations = append(presentations, p)
	}
	presRows.Close()
	if err := presRows.Err(); err != nil {
		writeErr(w, 500, err.Error())
		return
	}

	// Recent chats (newest 12).
	type chatRow struct {
		ID        string `json:"id"`
		UserEmail string `json:"userEmail"`
		Title     string `json:"title"`
		Model     string `json:"model"`
		CreatedAt string `json:"createdAt"`
	}
	chatRows, err := h.db.Pool.Query(ctx, `
		SELECT c.id::text, COALESCE(u.email, ''), COALESCE(c.title, ''), COALESCE(c.model, ''), c.created_at::text
		FROM chats c LEFT JOIN users u ON u.id = c.user_id
		ORDER BY c.created_at DESC LIMIT 12
	`)
	if err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	chats := []chatRow{}
	for chatRows.Next() {
		var c chatRow
		if err := chatRows.Scan(&c.ID, &c.UserEmail, &c.Title, &c.Model, &c.CreatedAt); err != nil {
			chatRows.Close()
			writeErr(w, 500, err.Error())
			return
		}
		chats = append(chats, c)
	}
	chatRows.Close()
	if err := chatRows.Err(); err != nil {
		writeErr(w, 500, err.Error())
		return
	}

	// Recent projects (newest 12). projects has a `name` column (verified 002_spaces,
	// carried over verbatim by migration 057's table rename).
	type projectRow struct {
		ID        string `json:"id"`
		UserEmail string `json:"userEmail"`
		Name      string `json:"name"`
		CreatedAt string `json:"createdAt"`
	}
	projectRows, err := h.db.Pool.Query(ctx, `
		SELECT s.id::text, COALESCE(u.email, ''), s.name, s.created_at::text
		FROM projects s LEFT JOIN users u ON u.id = s.user_id
		ORDER BY s.created_at DESC LIMIT 12
	`)
	if err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	projects := []projectRow{}
	for projectRows.Next() {
		var s projectRow
		if err := projectRows.Scan(&s.ID, &s.UserEmail, &s.Name, &s.CreatedAt); err != nil {
			projectRows.Close()
			writeErr(w, 500, err.Error())
			return
		}
		projects = append(projects, s)
	}
	projectRows.Close()
	if err := projectRows.Err(); err != nil {
		writeErr(w, 500, err.Error())
		return
	}

	writeJSON(w, 200, map[string]any{
		"counts": c,
		"recent": map[string]any{
			"media":         media,
			"presentations": presentations,
			"chats":         chats,
			"projects":      projects,
		},
	})
}

// ─── GET /api/admin/system ───────────────────────────────────────────────────

func (h *Handler) System(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()

	// Plans from the billing package, in display order.
	type planInfo struct {
		ID      string   `json:"id"`
		Name    string   `json:"name"`
		Price   int      `json:"price"`
		Credits int      `json:"credits"`
		Models  []string `json:"models"`
	}
	plans := make([]planInfo, 0, len(billing.PlanOrder))
	for _, pid := range billing.PlanOrder {
		p := billing.Plans[pid]
		models := make([]string, 0, len(p.Models))
		for m := range p.Models {
			models = append(models, m)
		}
		plans = append(plans, planInfo{ID: pid, Name: p.Name, Price: p.Price, Credits: p.Credits, Models: models})
	}

	// Models — static registry mirrored from billing model ids.
	type modelInfo struct {
		ID   string `json:"id"`
		Name string `json:"name"`
	}
	models := map[string][]modelInfo{
		"text": {
			{ID: "deepseek-v4-pro", Name: "DeepSeek V4 Pro"},
			{ID: "glm-5.1", Name: "GLM 5.1"},
			{ID: "qwen-3.7-flash", Name: "Qwen 3.7 Flash"},
			{ID: "qwen-3.7-plus", Name: "Qwen 3.7 Plus"},
			{ID: "qwen-3.8-max", Name: "Qwen 3.8 Max"},
			{ID: "deepseek-v4-flash-0731", Name: "DeepSeek V4 Flash"},
			{ID: "sonnet-4.6", Name: "Claude Sonnet 4.6"},
			{ID: "sonnet-5", Name: "Claude Sonnet 5"},
			{ID: "opus-5", Name: "Claude Opus 5"},
			{ID: "gpt-5.6-luna", Name: "GPT 5.6 Luna"},
			// opus-4.8 / gpt-5.5 / qwen-3.7-max are RETIRED from the picker (no
			// longer offered on any plan) but kept here, like sonnet-4.6 and
			// gemini-3.1-flash-lite below, purely so HISTORICAL admin records that
			// used them still show a real name instead of a raw id.
			{ID: "opus-4.8", Name: "Claude Opus 4.8"},
			{ID: "gpt-5.5", Name: "GPT-5.5"},
			{ID: "qwen-3.7-max", Name: "Qwen 3.7 Max"},
			// gemini-3.1-flash-lite is retired from the picker (replaced by
			// qwen-3.7-flash as the free/anonymous default) but kept here, like
			// sonnet-4.6 above, purely so HISTORICAL admin records that used it
			// still show a real name instead of a raw id — it is never offered.
			{ID: "gemini-3.1-flash-lite", Name: "Gemini Flash Lite 3.1"},
		},
		"image": {
			{ID: "wan2.7-image-pro", Name: "Wan 2.7 Image Pro"},
			{ID: "qwen-image-2.0-pro", Name: "Qwen Image 2.0 Pro"},
			{ID: "wan2.2-image-flash", Name: "Wan 2.2 Image Flash"},
			{ID: "wan2.2-image-plus", Name: "Wan 2.2 Image Plus"},
			{ID: "wan2.5-image", Name: "Wan 2.5 Image"},
			{ID: "wan2.1-image", Name: "Wan 2.1 Image"},
			{ID: "gpt-image-2", Name: "GPT Image 2"},
			{ID: "gpt-image-1.5", Name: "GPT Image 1.5"},
		},
		// "video" category removed along with video GENERATION (product
		// decision) — this registry mirrors currently-offered billing model
		// ids, and no video model id is offered anymore. The historical
		// "videos" COUNT elsewhere on this dashboard (media_assets kind='video')
		// is untouched — that's reporting on past generations, not this list.
	}

	// Health — ping the DB.
	dbHealth := "ok"
	var nowUTC string
	if err := h.db.Pool.QueryRow(ctx, `SELECT (now() AT TIME ZONE 'utc')::text`).Scan(&nowUTC); err != nil {
		dbHealth = "down"
		nowUTC = time.Now().UTC().Format(time.RFC3339)
	}

	type totals struct {
		Users          int64 `json:"users"`
		ActiveSessions int64 `json:"activeSessions"`
		AuditEvents    int64 `json:"auditEvents"`
	}
	var t totals
	// Best-effort: if the DB is down the health block already reflects it.
	_ = h.db.Pool.QueryRow(ctx, `
		SELECT
			(SELECT COUNT(*) FROM users),
			(SELECT COUNT(*) FROM sessions WHERE expires_at > now()),
			(SELECT COUNT(*) FROM audit_log)
	`).Scan(&t.Users, &t.ActiveSessions, &t.AuditEvents)

	writeJSON(w, 200, map[string]any{
		"plans":  plans,
		"models": models,
		"health": map[string]any{"db": dbHealth, "nowUTC": nowUTC},
		"totals": t,
	})
}
