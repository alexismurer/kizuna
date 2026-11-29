"use client";

import { useEffect, useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import { rpcErrorKey } from "@/lib/game/errors";
import { loadAuctions } from "@/lib/market/auctions";
import { formatCountdown, valueDelta } from "@/lib/market/format";
import type { Auction, MarketFilters } from "@/lib/market/types";
import { createBrowserClient } from "@/lib/supabase/client";
import { BidAction } from "./BidAction";
import { Toast } from "./Dialog";
import { LotModal } from "./LotModal";
import { LotTile } from "./LotTile";
import { useMarketLive } from "./useMarketLive";

const SOON_MS = 5 * 60 * 1000;

export function AuctionsTab({
  filters,
  initial,
  initialMore,
  currency,
  me,
  total,
  isAdmin,
}: {
  filters: MarketFilters;
  initial: Auction[];
  initialMore: boolean;
  currency: number;
  me: string | null;
  total: number;
  isAdmin: boolean;
}) {
  const t = useTranslations("market");
  const te = useTranslations();
  const format = useFormatter();
  const router = useRouter();
  useMarketLive(["auctions"], {}, 3000);
  const [auctions, setAuctions] = useState(initial);
  const [more, setMore] = useState(initialMore);
  // a live refresh brings new server data: start over from it
  const [shown, setShown] = useState(initial);
  if (shown !== initial) {
    setShown(initial);
    setAuctions(initial);
    setMore(initialMore);
  }
  const [loading, setLoading] = useState(false);
  const [bidding, setBidding] = useState<Auction | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  async function loadMore() {
    setLoading(true);
    try {
      const page = await loadAuctions(createBrowserClient(), filters, auctions.length);
      setAuctions((l) => [...l, ...page.auctions.filter((n) => !l.some((o) => o.id === n.id))]);
      setMore(page.more);
    } catch {
      setToast(te("errors.unknown"));
    } finally {
      setLoading(false);
    }
  }

  // the modal follows live changes of the auction it shows
  const target = bidding ? (auctions.find((a) => a.id === bidding.id) ?? bidding) : null;

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-common">
        {more
          ? t("auction.countMore", { count: format.number(auctions.length) })
          : t("auction.count", { count: auctions.length })}
      </p>
      {auctions.length === 0 ? (
        <p className="text-common">{t("auction.empty")}</p>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fill,minmax(13rem,1fr))]">
          {auctions.map((a) => (
            <AuctionCard key={a.id} auction={a} total={total} now={now} me={me} onOpen={() => setBidding(a)} />
          ))}
        </ul>
      )}
      {more && (
        <button
          type="button"
          onClick={loadMore}
          disabled={loading}
          className="self-center rounded-full border border-border px-5 py-2 text-sm hover:border-cta disabled:opacity-50"
        >
          {t("loadMore")}
        </button>
      )}

      {target && (
        <AuctionModal
          auction={target}
          total={total}
          now={now}
          me={me}
          currency={currency}
          isAdmin={isAdmin}
          onClose={() => setBidding(null)}
          onPlaced={(amount) => {
            setBidding(null);
            setToast(t("auction.placed", { amount: format.number(amount), name: target.card.name }));
            router.refresh();
          }}
          onCancelled={() => {
            setBidding(null);
            setAuctions((l) => l.filter((x) => x.id !== target.id));
            setToast(t("auction.adminDone"));
            router.refresh();
          }}
        />
      )}
      {toast && <Toast message={toast} onDone={() => setToast(null)} />}
    </div>
  );
}

function AuctionCard({
  auction,
  total,
  now,
  me,
  onOpen,
}: {
  auction: Auction;
  total: number;
  now: number;
  me: string | null;
  onOpen: () => void;
}) {
  const t = useTranslations("market");
  const price = auction.topBid ?? auction.startPrice;
  const left = Date.parse(auction.endsAt) - now;
  const countdown = formatCountdown(left);
  const mine = auction.sellerId === me;
  // only an open auction of someone else takes bids
  const biddable = !mine && countdown !== null;

  return (
    <LotTile
      card={auction.card}
      total={total}
      label={biddable ? t("auction.bid", { name: auction.card.name }) : t("openCard", { name: auction.card.name })}
      onOpen={onOpen}
      auction
      time={{ text: countdown ?? t("auction.ended"), urgent: countdown === null || left < SOON_MS }}
      price={price}
      bids={t("auction.bids", { count: auction.bidCount })}
      seller={auction.seller}
      delta={valueDelta(price, auction.value)}
      flag={
        mine
          ? { text: t("yours"), tone: "mine" }
          : countdown !== null && auction.topBidder === me
            ? { text: t("auction.leading"), tone: "lead" }
            : undefined
      }
    />
  );
}

function AuctionModal({
  auction,
  total,
  now,
  me,
  currency,
  isAdmin,
  onClose,
  onPlaced,
  onCancelled,
}: {
  auction: Auction;
  total: number;
  now: number;
  me: string | null;
  currency: number;
  isAdmin: boolean;
  onClose: () => void;
  onPlaced: (amount: number) => void;
  onCancelled: () => void;
}) {
  const t = useTranslations("market");
  const left = Date.parse(auction.endsAt) - now;
  const countdown = formatCountdown(left);
  const mine = auction.sellerId === me;

  return (
    <LotModal
      card={auction.card}
      sourceId={auction.sourceId}
      total={total}
      auction
      seller={auction.seller}
      priceLabel={auction.topBid === null ? t("auction.startPrice") : t("auction.currentBid")}
      price={auction.topBid ?? auction.startPrice}
      priceNote={t("auction.bids", { count: auction.bidCount })}
      status={{
        label: t("auction.endsIn"),
        value: countdown ?? t("auction.ended"),
        urgent: countdown === null || left < SOON_MS,
      }}
      onClose={onClose}
    >
      {mine ? (
        <p className="rounded-xl border border-accent py-3 text-center font-bold text-accent">{t("lot.yours")}</p>
      ) : countdown === null ? null : (
        <>
          {auction.topBidder === me && (
            <p className="rounded-xl border border-uncommon/50 bg-uncommon/10 px-3 py-2 text-sm font-bold text-uncommon">
              {t("lot.leading")}
            </p>
          )}
          <BidAction auction={auction} currency={currency} onPlaced={onPlaced} />
        </>
      )}
      {isAdmin && countdown !== null && <AdminCancel auctionId={auction.id} onCancelled={onCancelled} />}
    </LotModal>
  );
}

// Admins only: cancel any open auction (the top bid is refunded, the card goes back to the seller)
function AdminCancel({ auctionId, onCancelled }: { auctionId: number; onCancelled: () => void }) {
  const t = useTranslations("market.auction");
  const te = useTranslations();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function cancel() {
    setBusy(true);
    setError(null);
    try {
      const { error: rpcError } = await createBrowserClient().rpc("admin_cancel_auction", { p_id: auctionId });
      if (rpcError) setError(rpcErrorKey(rpcError.message));
      else onCancelled();
    } catch {
      setError("errors.unknown");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-2 border-t border-border pt-3">
      {confirming ? (
        <>
          <p className="text-sm text-common">{t("adminConfirm")}</p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={cancel}
              disabled={busy}
              className="h-10 flex-1 rounded-[10px] bg-red-500 px-4 text-sm font-bold text-white transition hover:brightness-110 disabled:opacity-50"
            >
              {t("adminYes")}
            </button>
            <button
              type="button"
              onClick={() => setConfirming(false)}
              disabled={busy}
              className="h-10 rounded-[10px] border border-border px-4 text-sm font-bold hover:border-white/40"
            >
              {t("dialog.cancel")}
            </button>
          </div>
        </>
      ) : (
        <button
          type="button"
          onClick={() => setConfirming(true)}
          className="h-10 rounded-[10px] border border-red-500/60 px-4 text-sm font-bold text-red-400 transition-colors hover:bg-red-500/10"
        >
          {t("adminCancel")}
        </button>
      )}
      {error && (
        <p role="alert" className="text-[13px] text-red-400">
          {te(error)}
        </p>
      )}
    </div>
  );
}
