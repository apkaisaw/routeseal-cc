/// Module: route_seal
/// On-chain AI-service assurance: endpoint registration, audits, certificates,
/// and SLA settlement gated on verified audit results.
module route_seal::route_seal;

use sui::coin::{Self, Coin};
use sui::balance::{Self, Balance};
use sui::sui::SUI;
use sui::clock::{Self, Clock};
use sui::event;
use std::string::{Self, String};

// ===== Status codes =====
const VERIFIED: u8 = 0;
#[allow(unused_const)]
const DEGRADED: u8 = 1;
const INCONCLUSIVE: u8 = 2;
#[allow(unused_const)]
const EXPIRED: u8 = 3;

// ===== Abort codes =====
const ENotVerified: u64 = 0;
const EPolicyMismatch: u64 = 1;
const EEndpointMismatch: u64 = 2;
const EExpired: u64 = 3;
const EAlreadySettled: u64 = 4;
const EInsufficientFunds: u64 = 5;
const EWrongAuditor: u64 = 6;
const ENotBuyer: u64 = 7;
const ENotYetExpired: u64 = 8;
const ENoAccess: u64 = 9;

// ===== Objects =====

/// Shared record describing a service endpoint and its claimed profile.
public struct EndpointRecord has key {
    id: UID,
    owner: address,
    alias: String,
    claimed_profile: String,
}

/// Shared, mutable certificate reflecting the latest published audit for an endpoint.
/// `auditor` records which AuditorCap holder published the latest result; settlement
/// only honours certificates produced by the SLA's designated auditor.
public struct Certificate has key {
    id: UID,
    endpoint_id: ID,
    policy_hash: vector<u8>,
    status: u8,
    valid_until_ms: u64,
    evidence_ref: String,
    epoch: u64,
    auditor: address,
}

/// Shared immutable record of a single audit epoch (no mutators).
public struct AuditEpoch has key {
    id: UID,
    endpoint_id: ID,
    epoch: u64,
    policy_hash: vector<u8>,
    status: u8,
    evidence_ref: String,
    evaluator_hash: vector<u8>,
    created_ms: u64,
}

/// Capability authorizing an address to commit and publish audits.
public struct AuditorCap has key, store {
    id: UID,
    auditor: address,
}

/// Shared SLA escrow between a buyer and a provider, settled per verified epoch.
public struct SLAContract has key {
    id: UID,
    buyer: address,
    provider: address,
    endpoint_id: ID,
    policy_hash: vector<u8>,
    auditor: address,
    price_per_epoch: u64,
    funds: Balance<SUI>,
    last_settled_epoch: u64,
    status: u8,
}

// ===== Events =====

public struct EndpointRegistered has copy, drop {
    endpoint_id: ID,
    owner: address,
}

public struct AuditCommitted has copy, drop {
    auditor: address,
    endpoint_id: ID,
    epoch: u64,
}

public struct AuditPublished has copy, drop {
    status: u8,
    epoch: u64,
    evidence_ref: String,
}

public struct SlaCreated has copy, drop {
    sla_id: ID,
    buyer: address,
    provider: address,
}

public struct Settled has copy, drop {
    epoch: u64,
    amount: u64,
}

public struct SlaCancelled has copy, drop {
    sla_id: ID,
}

public struct CertificateExpired has copy, drop {
    endpoint_id: ID,
    epoch: u64,
}

// ===== Functions =====

/// Register an endpoint and create its initial (inconclusive) certificate.
public fun register_endpoint(
    alias: vector<u8>,
    claimed_profile: vector<u8>,
    ctx: &mut TxContext,
) {
    let endpoint = EndpointRecord {
        id: object::new(ctx),
        owner: ctx.sender(),
        alias: string::utf8(alias),
        claimed_profile: string::utf8(claimed_profile),
    };
    let endpoint_id = object::id(&endpoint);

    let cert = Certificate {
        id: object::new(ctx),
        endpoint_id,
        policy_hash: vector::empty<u8>(),
        status: INCONCLUSIVE,
        valid_until_ms: 0,
        evidence_ref: string::utf8(b""),
        epoch: 0,
        auditor: @0x0,
    };

    event::emit(EndpointRegistered { endpoint_id, owner: ctx.sender() });

    transfer::share_object(endpoint);
    transfer::share_object(cert);
}

/// Mint an auditor capability for the sender.
public fun mint_auditor_cap(ctx: &mut TxContext) {
    let cap = AuditorCap { id: object::new(ctx), auditor: ctx.sender() };
    transfer::transfer(cap, ctx.sender());
}

/// Pre-commit to an audit (hash commitment) before publishing results.
public fun commit_audit(
    cap: &AuditorCap,
    endpoint_id: ID,
    _policy_hash: vector<u8>,
    _probe_pack_hash: vector<u8>,
    _evaluator_hash: vector<u8>,
    epoch: u64,
    _clock: &Clock,
    _ctx: &mut TxContext,
) {
    event::emit(AuditCommitted { auditor: cap.auditor, endpoint_id, epoch });
}

/// Publish audit results: record an immutable AuditEpoch and update the certificate.
public fun publish_audit(
    cap: &AuditorCap,
    cert: &mut Certificate,
    endpoint_id: ID,
    epoch: u64,
    status: u8,
    evidence_ref: vector<u8>,
    policy_hash: vector<u8>,
    evaluator_hash: vector<u8>,
    valid_until_ms: u64,
    clock: &Clock,
    ctx: &mut TxContext,
) {
    assert!(cert.endpoint_id == endpoint_id, EEndpointMismatch);

    let evidence = string::utf8(evidence_ref);

    let record = AuditEpoch {
        id: object::new(ctx),
        endpoint_id,
        epoch,
        policy_hash,
        status,
        evidence_ref: evidence,
        evaluator_hash,
        created_ms: clock::timestamp_ms(clock),
    };

    cert.status = status;
    cert.valid_until_ms = valid_until_ms;
    cert.evidence_ref = evidence;
    cert.policy_hash = policy_hash;
    cert.epoch = epoch;
    cert.auditor = cap.auditor;

    event::emit(AuditPublished { status, epoch, evidence_ref: evidence });

    transfer::share_object(record);
}

/// Create and fund a shared SLA escrow contract.
public fun create_sla(
    funds: Coin<SUI>,
    provider: address,
    endpoint_id: ID,
    policy_hash: vector<u8>,
    auditor: address,
    price_per_epoch: u64,
    ctx: &mut TxContext,
) {
    let sla = SLAContract {
        id: object::new(ctx),
        buyer: ctx.sender(),
        provider,
        endpoint_id,
        policy_hash,
        auditor,
        price_per_epoch,
        funds: coin::into_balance(funds),
        last_settled_epoch: 0,
        status: 0,
    };
    let sla_id = object::id(&sla);

    event::emit(SlaCreated { sla_id, buyer: ctx.sender(), provider });

    transfer::share_object(sla);
}

/// Add more funds to an existing SLA escrow.
public fun fund_sla(sla: &mut SLAContract, c: Coin<SUI>) {
    balance::join(&mut sla.funds, coin::into_balance(c));
}

/// Settle one verified epoch: pay the provider and advance the settlement cursor.
public fun settle_epoch(
    sla: &mut SLAContract,
    cert: &Certificate,
    clock: &Clock,
    ctx: &mut TxContext,
) {
    assert!(cert.endpoint_id == sla.endpoint_id, EEndpointMismatch);
    assert!(cert.policy_hash == sla.policy_hash, EPolicyMismatch);
    // The certificate must have been produced by THIS SLA's designated auditor.
    // Without this, anyone could mint a cap, forge a VERIFIED cert, and drain the escrow.
    assert!(cert.auditor == sla.auditor, EWrongAuditor);
    assert!(cert.status == VERIFIED, ENotVerified);
    assert!(clock::timestamp_ms(clock) <= cert.valid_until_ms, EExpired);
    // Epochs are 1-indexed: last_settled_epoch starts at 0, so epoch 0 is never settleable.
    assert!(cert.epoch > sla.last_settled_epoch, EAlreadySettled);
    assert!(balance::value(&sla.funds) >= sla.price_per_epoch, EInsufficientFunds);

    let amount = sla.price_per_epoch;
    let paid = balance::split(&mut sla.funds, amount);
    let coin_out = coin::from_balance(paid, ctx);
    transfer::public_transfer(coin_out, sla.provider);

    sla.last_settled_epoch = cert.epoch;

    event::emit(Settled { epoch: cert.epoch, amount });
}

/// Cancel an SLA and refund all remaining funds to the buyer.
public fun cancel_sla(sla: &mut SLAContract, ctx: &mut TxContext) {
    assert!(ctx.sender() == sla.buyer, ENotBuyer);

    let refund = balance::withdraw_all(&mut sla.funds);
    let coin_out = coin::from_balance(refund, ctx);
    transfer::public_transfer(coin_out, sla.buyer);

    event::emit(SlaCancelled { sla_id: object::id(sla) });
}

/// Flip a stale certificate's status to EXPIRED once its validity window has passed.
/// Permissionless (any keeper can call it) and idempotent: a no-op if already expired.
public fun expire_certificate(cert: &mut Certificate, clock: &Clock) {
    if (cert.status != EXPIRED) {
        assert!(clock::timestamp_ms(clock) > cert.valid_until_ms, ENotYetExpired);
        cert.status = EXPIRED;
        event::emit(CertificateExpired { endpoint_id: cert.endpoint_id, epoch: cert.epoch });
    };
}

/// Seal access policy: only the address recorded on an AuditorCap may decrypt
/// data sealed under this package's identity namespace (e.g. a pre-committed,
/// not-yet-run probe pack). Object ownership already restricts who can pass
/// `cap` into this call; the assert is defense-in-depth against a transferred cap.
entry fun seal_approve(_id: vector<u8>, cap: &AuditorCap, ctx: &TxContext) {
    assert!(cap.auditor == ctx.sender(), ENoAccess);
}

// ===========================================================================
// Tests
// ===========================================================================

#[test_only]
use sui::test_scenario as ts;
#[test_only]
use sui::coin::mint_for_testing;

#[test_only]
const BUYER: address = @0xB0B;
#[test_only]
const PROVIDER: address = @0x9120;
#[test_only]
const AUDITOR: address = @0xADD;
#[test_only]
const OUTSIDER: address = @0xBAD;

#[test_only]
const ONE_SUI: u64 = 1_000_000_000;

#[test_only]
const POLICY: vector<u8> = b"policy-hash-v1";
#[test_only]
const OTHER_POLICY: vector<u8> = b"policy-hash-v2";

#[test_only]
fun some_id(): ID {
    object::id_from_address(@0xDEAD)
}

/// Helper: register an endpoint, returning the endpoint_id captured from the event flow.
/// Since we cannot read events here, we recompute by fetching the shared Certificate.
#[test_only]
fun mint_3_sui(ctx: &mut TxContext): Coin<SUI> {
    mint_for_testing<SUI>(3 * ONE_SUI, ctx)
}

#[test]
fun test_happy_path() {
    let mut scenario = ts::begin(BUYER);

    // Register endpoint (by buyer here, owner irrelevant to settlement).
    ts::next_tx(&mut scenario, PROVIDER);
    {
        register_endpoint(b"endpoint-1", b"profile-x", ts::ctx(&mut scenario));
    };

    // Grab the shared Certificate to learn the real endpoint_id.
    ts::next_tx(&mut scenario, PROVIDER);
    let cert = ts::take_shared<Certificate>(&scenario);
    let endpoint_id = cert.endpoint_id;
    ts::return_shared(cert);

    // Mint auditor cap.
    ts::next_tx(&mut scenario, AUDITOR);
    {
        mint_auditor_cap(ts::ctx(&mut scenario));
    };

    // Create SLA funded with 3 SUI, price 1 SUI per epoch.
    ts::next_tx(&mut scenario, BUYER);
    {
        let funds = mint_3_sui(ts::ctx(&mut scenario));
        create_sla(
            funds,
            PROVIDER,
            endpoint_id,
            POLICY,
            AUDITOR,
            ONE_SUI,
            ts::ctx(&mut scenario),
        );
    };

    // Publish a VERIFIED audit for epoch 1 with a far-future expiry.
    ts::next_tx(&mut scenario, AUDITOR);
    {
        let cap = ts::take_from_sender<AuditorCap>(&scenario);
        let mut cert = ts::take_shared<Certificate>(&scenario);
        let clock = clock::create_for_testing(ts::ctx(&mut scenario));
        publish_audit(
            &cap,
            &mut cert,
            endpoint_id,
            1,
            VERIFIED,
            b"evidence://walrus/abc",
            POLICY,
            b"evaluator-1",
            10_000_000,
            &clock,
            ts::ctx(&mut scenario),
        );
        clock::destroy_for_testing(clock);
        ts::return_shared(cert);
        ts::return_to_sender(&scenario, cap);
    };

    // Settle epoch 1.
    ts::next_tx(&mut scenario, BUYER);
    {
        let mut sla = ts::take_shared<SLAContract>(&scenario);
        let cert = ts::take_shared<Certificate>(&scenario);
        let mut clock = clock::create_for_testing(ts::ctx(&mut scenario));
        clock::set_for_testing(&mut clock, 1_000);
        settle_epoch(&mut sla, &cert, &clock, ts::ctx(&mut scenario));
        assert!(sla.last_settled_epoch == 1, 100);
        assert!(balance::value(&sla.funds) == 2 * ONE_SUI, 101);
        clock::destroy_for_testing(clock);
        ts::return_shared(cert);
        ts::return_shared(sla);
    };

    // Provider received 1 SUI.
    ts::next_tx(&mut scenario, PROVIDER);
    {
        let paid = ts::take_from_sender<Coin<SUI>>(&scenario);
        assert!(coin::value(&paid) == ONE_SUI, 102);
        ts::return_to_sender(&scenario, paid);
    };

    ts::end(scenario);
}

#[test]
#[expected_failure(abort_code = EWrongAuditor)]
fun test_wrong_auditor() {
    let mut scenario = ts::begin(BUYER);

    ts::next_tx(&mut scenario, PROVIDER);
    {
        register_endpoint(b"e", b"p", ts::ctx(&mut scenario));
    };
    ts::next_tx(&mut scenario, PROVIDER);
    let cert0 = ts::take_shared<Certificate>(&scenario);
    let endpoint_id = cert0.endpoint_id;
    ts::return_shared(cert0);

    // SLA designates AUDITOR as its trusted auditor.
    ts::next_tx(&mut scenario, BUYER);
    {
        let funds = mint_3_sui(ts::ctx(&mut scenario));
        create_sla(funds, PROVIDER, endpoint_id, POLICY, AUDITOR, ONE_SUI, ts::ctx(&mut scenario));
    };

    // OUTSIDER mints their OWN cap and forges a VERIFIED cert for the same endpoint/policy.
    ts::next_tx(&mut scenario, OUTSIDER);
    {
        mint_auditor_cap(ts::ctx(&mut scenario));
    };
    ts::next_tx(&mut scenario, OUTSIDER);
    {
        let cap = ts::take_from_sender<AuditorCap>(&scenario);
        let mut cert = ts::take_shared<Certificate>(&scenario);
        let clock = clock::create_for_testing(ts::ctx(&mut scenario));
        publish_audit(
            &cap, &mut cert, endpoint_id, 1, VERIFIED,
            b"ev", POLICY, b"eval", 10_000_000, &clock, ts::ctx(&mut scenario),
        );
        clock::destroy_for_testing(clock);
        ts::return_shared(cert);
        ts::return_to_sender(&scenario, cap);
    };

    // Settlement must abort: cert.auditor (OUTSIDER) != sla.auditor (AUDITOR).
    ts::next_tx(&mut scenario, BUYER);
    {
        let mut sla = ts::take_shared<SLAContract>(&scenario);
        let cert = ts::take_shared<Certificate>(&scenario);
        let clock = clock::create_for_testing(ts::ctx(&mut scenario));
        settle_epoch(&mut sla, &cert, &clock, ts::ctx(&mut scenario));
        clock::destroy_for_testing(clock);
        ts::return_shared(cert);
        ts::return_shared(sla);
    };

    ts::end(scenario);
}

#[test]
#[expected_failure(abort_code = ENotVerified)]
fun test_degraded_not_verified() {
    let mut scenario = ts::begin(BUYER);

    ts::next_tx(&mut scenario, PROVIDER);
    {
        register_endpoint(b"e", b"p", ts::ctx(&mut scenario));
    };
    ts::next_tx(&mut scenario, PROVIDER);
    let cert0 = ts::take_shared<Certificate>(&scenario);
    let endpoint_id = cert0.endpoint_id;
    ts::return_shared(cert0);

    ts::next_tx(&mut scenario, AUDITOR);
    {
        mint_auditor_cap(ts::ctx(&mut scenario));
    };

    ts::next_tx(&mut scenario, BUYER);
    {
        let funds = mint_3_sui(ts::ctx(&mut scenario));
        create_sla(funds, PROVIDER, endpoint_id, POLICY, AUDITOR, ONE_SUI, ts::ctx(&mut scenario));
    };

    ts::next_tx(&mut scenario, AUDITOR);
    {
        let cap = ts::take_from_sender<AuditorCap>(&scenario);
        let mut cert = ts::take_shared<Certificate>(&scenario);
        let clock = clock::create_for_testing(ts::ctx(&mut scenario));
        publish_audit(
            &cap, &mut cert, endpoint_id, 1, DEGRADED,
            b"ev", POLICY, b"eval", 10_000_000, &clock, ts::ctx(&mut scenario),
        );
        clock::destroy_for_testing(clock);
        ts::return_shared(cert);
        ts::return_to_sender(&scenario, cap);
    };

    ts::next_tx(&mut scenario, BUYER);
    {
        let mut sla = ts::take_shared<SLAContract>(&scenario);
        let cert = ts::take_shared<Certificate>(&scenario);
        let clock = clock::create_for_testing(ts::ctx(&mut scenario));
        settle_epoch(&mut sla, &cert, &clock, ts::ctx(&mut scenario));
        clock::destroy_for_testing(clock);
        ts::return_shared(cert);
        ts::return_shared(sla);
    };

    ts::end(scenario);
}

#[test]
#[expected_failure(abort_code = EAlreadySettled)]
fun test_settle_twice() {
    let mut scenario = ts::begin(BUYER);

    ts::next_tx(&mut scenario, PROVIDER);
    {
        register_endpoint(b"e", b"p", ts::ctx(&mut scenario));
    };
    ts::next_tx(&mut scenario, PROVIDER);
    let cert0 = ts::take_shared<Certificate>(&scenario);
    let endpoint_id = cert0.endpoint_id;
    ts::return_shared(cert0);

    ts::next_tx(&mut scenario, AUDITOR);
    {
        mint_auditor_cap(ts::ctx(&mut scenario));
    };

    ts::next_tx(&mut scenario, BUYER);
    {
        let funds = mint_3_sui(ts::ctx(&mut scenario));
        create_sla(funds, PROVIDER, endpoint_id, POLICY, AUDITOR, ONE_SUI, ts::ctx(&mut scenario));
    };

    ts::next_tx(&mut scenario, AUDITOR);
    {
        let cap = ts::take_from_sender<AuditorCap>(&scenario);
        let mut cert = ts::take_shared<Certificate>(&scenario);
        let clock = clock::create_for_testing(ts::ctx(&mut scenario));
        publish_audit(
            &cap, &mut cert, endpoint_id, 1, VERIFIED,
            b"ev", POLICY, b"eval", 10_000_000, &clock, ts::ctx(&mut scenario),
        );
        clock::destroy_for_testing(clock);
        ts::return_shared(cert);
        ts::return_to_sender(&scenario, cap);
    };

    // First settle succeeds.
    ts::next_tx(&mut scenario, BUYER);
    {
        let mut sla = ts::take_shared<SLAContract>(&scenario);
        let cert = ts::take_shared<Certificate>(&scenario);
        let clock = clock::create_for_testing(ts::ctx(&mut scenario));
        settle_epoch(&mut sla, &cert, &clock, ts::ctx(&mut scenario));
        clock::destroy_for_testing(clock);
        ts::return_shared(cert);
        ts::return_shared(sla);
    };

    // Second settle (same epoch) aborts.
    ts::next_tx(&mut scenario, BUYER);
    {
        let mut sla = ts::take_shared<SLAContract>(&scenario);
        let cert = ts::take_shared<Certificate>(&scenario);
        let clock = clock::create_for_testing(ts::ctx(&mut scenario));
        settle_epoch(&mut sla, &cert, &clock, ts::ctx(&mut scenario));
        clock::destroy_for_testing(clock);
        ts::return_shared(cert);
        ts::return_shared(sla);
    };

    ts::end(scenario);
}

#[test]
#[expected_failure(abort_code = EExpired)]
fun test_expired() {
    let mut scenario = ts::begin(BUYER);

    ts::next_tx(&mut scenario, PROVIDER);
    {
        register_endpoint(b"e", b"p", ts::ctx(&mut scenario));
    };
    ts::next_tx(&mut scenario, PROVIDER);
    let cert0 = ts::take_shared<Certificate>(&scenario);
    let endpoint_id = cert0.endpoint_id;
    ts::return_shared(cert0);

    ts::next_tx(&mut scenario, AUDITOR);
    {
        mint_auditor_cap(ts::ctx(&mut scenario));
    };

    ts::next_tx(&mut scenario, BUYER);
    {
        let funds = mint_3_sui(ts::ctx(&mut scenario));
        create_sla(funds, PROVIDER, endpoint_id, POLICY, AUDITOR, ONE_SUI, ts::ctx(&mut scenario));
    };

    // valid_until_ms = 5_000.
    ts::next_tx(&mut scenario, AUDITOR);
    {
        let cap = ts::take_from_sender<AuditorCap>(&scenario);
        let mut cert = ts::take_shared<Certificate>(&scenario);
        let clock = clock::create_for_testing(ts::ctx(&mut scenario));
        publish_audit(
            &cap, &mut cert, endpoint_id, 1, VERIFIED,
            b"ev", POLICY, b"eval", 5_000, &clock, ts::ctx(&mut scenario),
        );
        clock::destroy_for_testing(clock);
        ts::return_shared(cert);
        ts::return_to_sender(&scenario, cap);
    };

    // now = 6_000 > valid_until -> expired.
    ts::next_tx(&mut scenario, BUYER);
    {
        let mut sla = ts::take_shared<SLAContract>(&scenario);
        let cert = ts::take_shared<Certificate>(&scenario);
        let mut clock = clock::create_for_testing(ts::ctx(&mut scenario));
        clock::set_for_testing(&mut clock, 6_000);
        settle_epoch(&mut sla, &cert, &clock, ts::ctx(&mut scenario));
        clock::destroy_for_testing(clock);
        ts::return_shared(cert);
        ts::return_shared(sla);
    };

    ts::end(scenario);
}

#[test]
#[expected_failure(abort_code = EEndpointMismatch)]
fun test_endpoint_mismatch() {
    let mut scenario = ts::begin(BUYER);

    ts::next_tx(&mut scenario, PROVIDER);
    {
        register_endpoint(b"e", b"p", ts::ctx(&mut scenario));
    };
    ts::next_tx(&mut scenario, PROVIDER);
    let cert0 = ts::take_shared<Certificate>(&scenario);
    let endpoint_id = cert0.endpoint_id;
    ts::return_shared(cert0);

    ts::next_tx(&mut scenario, AUDITOR);
    {
        mint_auditor_cap(ts::ctx(&mut scenario));
    };

    // SLA points at a DIFFERENT endpoint id.
    ts::next_tx(&mut scenario, BUYER);
    {
        let funds = mint_3_sui(ts::ctx(&mut scenario));
        create_sla(funds, PROVIDER, some_id(), POLICY, AUDITOR, ONE_SUI, ts::ctx(&mut scenario));
    };

    ts::next_tx(&mut scenario, AUDITOR);
    {
        let cap = ts::take_from_sender<AuditorCap>(&scenario);
        let mut cert = ts::take_shared<Certificate>(&scenario);
        let clock = clock::create_for_testing(ts::ctx(&mut scenario));
        publish_audit(
            &cap, &mut cert, endpoint_id, 1, VERIFIED,
            b"ev", POLICY, b"eval", 10_000_000, &clock, ts::ctx(&mut scenario),
        );
        clock::destroy_for_testing(clock);
        ts::return_shared(cert);
        ts::return_to_sender(&scenario, cap);
    };

    ts::next_tx(&mut scenario, BUYER);
    {
        let mut sla = ts::take_shared<SLAContract>(&scenario);
        let cert = ts::take_shared<Certificate>(&scenario);
        let clock = clock::create_for_testing(ts::ctx(&mut scenario));
        settle_epoch(&mut sla, &cert, &clock, ts::ctx(&mut scenario));
        clock::destroy_for_testing(clock);
        ts::return_shared(cert);
        ts::return_shared(sla);
    };

    ts::end(scenario);
}

#[test]
#[expected_failure(abort_code = EPolicyMismatch)]
fun test_policy_mismatch() {
    let mut scenario = ts::begin(BUYER);

    ts::next_tx(&mut scenario, PROVIDER);
    {
        register_endpoint(b"e", b"p", ts::ctx(&mut scenario));
    };
    ts::next_tx(&mut scenario, PROVIDER);
    let cert0 = ts::take_shared<Certificate>(&scenario);
    let endpoint_id = cert0.endpoint_id;
    ts::return_shared(cert0);

    ts::next_tx(&mut scenario, AUDITOR);
    {
        mint_auditor_cap(ts::ctx(&mut scenario));
    };

    // SLA policy differs from the cert policy.
    ts::next_tx(&mut scenario, BUYER);
    {
        let funds = mint_3_sui(ts::ctx(&mut scenario));
        create_sla(funds, PROVIDER, endpoint_id, OTHER_POLICY, AUDITOR, ONE_SUI, ts::ctx(&mut scenario));
    };

    ts::next_tx(&mut scenario, AUDITOR);
    {
        let cap = ts::take_from_sender<AuditorCap>(&scenario);
        let mut cert = ts::take_shared<Certificate>(&scenario);
        let clock = clock::create_for_testing(ts::ctx(&mut scenario));
        publish_audit(
            &cap, &mut cert, endpoint_id, 1, VERIFIED,
            b"ev", POLICY, b"eval", 10_000_000, &clock, ts::ctx(&mut scenario),
        );
        clock::destroy_for_testing(clock);
        ts::return_shared(cert);
        ts::return_to_sender(&scenario, cap);
    };

    ts::next_tx(&mut scenario, BUYER);
    {
        let mut sla = ts::take_shared<SLAContract>(&scenario);
        let cert = ts::take_shared<Certificate>(&scenario);
        let clock = clock::create_for_testing(ts::ctx(&mut scenario));
        settle_epoch(&mut sla, &cert, &clock, ts::ctx(&mut scenario));
        clock::destroy_for_testing(clock);
        ts::return_shared(cert);
        ts::return_shared(sla);
    };

    ts::end(scenario);
}

#[test]
#[expected_failure(abort_code = EInsufficientFunds)]
fun test_insufficient_funds() {
    let mut scenario = ts::begin(BUYER);

    ts::next_tx(&mut scenario, PROVIDER);
    {
        register_endpoint(b"e", b"p", ts::ctx(&mut scenario));
    };
    ts::next_tx(&mut scenario, PROVIDER);
    let cert0 = ts::take_shared<Certificate>(&scenario);
    let endpoint_id = cert0.endpoint_id;
    ts::return_shared(cert0);

    ts::next_tx(&mut scenario, AUDITOR);
    {
        mint_auditor_cap(ts::ctx(&mut scenario));
    };

    // Fund with 3 SUI but price per epoch is 10 SUI.
    ts::next_tx(&mut scenario, BUYER);
    {
        let funds = mint_3_sui(ts::ctx(&mut scenario));
        create_sla(funds, PROVIDER, endpoint_id, POLICY, AUDITOR, 10 * ONE_SUI, ts::ctx(&mut scenario));
    };

    ts::next_tx(&mut scenario, AUDITOR);
    {
        let cap = ts::take_from_sender<AuditorCap>(&scenario);
        let mut cert = ts::take_shared<Certificate>(&scenario);
        let clock = clock::create_for_testing(ts::ctx(&mut scenario));
        publish_audit(
            &cap, &mut cert, endpoint_id, 1, VERIFIED,
            b"ev", POLICY, b"eval", 10_000_000, &clock, ts::ctx(&mut scenario),
        );
        clock::destroy_for_testing(clock);
        ts::return_shared(cert);
        ts::return_to_sender(&scenario, cap);
    };

    ts::next_tx(&mut scenario, BUYER);
    {
        let mut sla = ts::take_shared<SLAContract>(&scenario);
        let cert = ts::take_shared<Certificate>(&scenario);
        let clock = clock::create_for_testing(ts::ctx(&mut scenario));
        settle_epoch(&mut sla, &cert, &clock, ts::ctx(&mut scenario));
        clock::destroy_for_testing(clock);
        ts::return_shared(cert);
        ts::return_shared(sla);
    };

    ts::end(scenario);
}

#[test]
#[expected_failure(abort_code = ENotBuyer)]
fun test_cancel_non_buyer() {
    let mut scenario = ts::begin(BUYER);

    ts::next_tx(&mut scenario, PROVIDER);
    {
        register_endpoint(b"e", b"p", ts::ctx(&mut scenario));
    };
    ts::next_tx(&mut scenario, PROVIDER);
    let cert0 = ts::take_shared<Certificate>(&scenario);
    let endpoint_id = cert0.endpoint_id;
    ts::return_shared(cert0);

    ts::next_tx(&mut scenario, BUYER);
    {
        let funds = mint_3_sui(ts::ctx(&mut scenario));
        create_sla(funds, PROVIDER, endpoint_id, POLICY, AUDITOR, ONE_SUI, ts::ctx(&mut scenario));
    };

    // Outsider tries to cancel -> ENotBuyer.
    ts::next_tx(&mut scenario, OUTSIDER);
    {
        let mut sla = ts::take_shared<SLAContract>(&scenario);
        cancel_sla(&mut sla, ts::ctx(&mut scenario));
        ts::return_shared(sla);
    };

    ts::end(scenario);
}

#[test]
fun test_cancel_by_buyer_refunds() {
    let mut scenario = ts::begin(BUYER);

    ts::next_tx(&mut scenario, PROVIDER);
    {
        register_endpoint(b"e", b"p", ts::ctx(&mut scenario));
    };
    ts::next_tx(&mut scenario, PROVIDER);
    let cert0 = ts::take_shared<Certificate>(&scenario);
    let endpoint_id = cert0.endpoint_id;
    ts::return_shared(cert0);

    ts::next_tx(&mut scenario, BUYER);
    {
        let funds = mint_3_sui(ts::ctx(&mut scenario));
        create_sla(funds, PROVIDER, endpoint_id, POLICY, AUDITOR, ONE_SUI, ts::ctx(&mut scenario));
    };

    ts::next_tx(&mut scenario, BUYER);
    {
        let mut sla = ts::take_shared<SLAContract>(&scenario);
        cancel_sla(&mut sla, ts::ctx(&mut scenario));
        assert!(balance::value(&sla.funds) == 0, 200);
        ts::return_shared(sla);
    };

    // Buyer got refunded 3 SUI.
    ts::next_tx(&mut scenario, BUYER);
    {
        let refund = ts::take_from_sender<Coin<SUI>>(&scenario);
        assert!(coin::value(&refund) == 3 * ONE_SUI, 201);
        ts::return_to_sender(&scenario, refund);
    };

    ts::end(scenario);
}

#[test]
fun test_expire_certificate_marks_expired() {
    let mut scenario = ts::begin(BUYER);

    ts::next_tx(&mut scenario, PROVIDER);
    {
        register_endpoint(b"e", b"p", ts::ctx(&mut scenario));
    };

    ts::next_tx(&mut scenario, AUDITOR);
    {
        mint_auditor_cap(ts::ctx(&mut scenario));
    };

    // Publish a VERIFIED cert valid until 5_000ms.
    ts::next_tx(&mut scenario, AUDITOR);
    {
        let cap = ts::take_from_sender<AuditorCap>(&scenario);
        let mut cert = ts::take_shared<Certificate>(&scenario);
        let endpoint_id = cert.endpoint_id;
        let clock = clock::create_for_testing(ts::ctx(&mut scenario));
        publish_audit(
            &cap, &mut cert, endpoint_id, 1, VERIFIED,
            b"ev", POLICY, b"eval", 5_000, &clock, ts::ctx(&mut scenario),
        );
        clock::destroy_for_testing(clock);
        ts::return_shared(cert);
        ts::return_to_sender(&scenario, cap);
    };

    // now = 6_000 > valid_until -> expires.
    ts::next_tx(&mut scenario, BUYER);
    {
        let mut cert = ts::take_shared<Certificate>(&scenario);
        let mut clock = clock::create_for_testing(ts::ctx(&mut scenario));
        clock::set_for_testing(&mut clock, 6_000);
        expire_certificate(&mut cert, &clock);
        assert!(cert.status == EXPIRED, 300);
        clock::destroy_for_testing(clock);
        ts::return_shared(cert);
    };

    // Idempotent: calling again after already EXPIRED is a no-op, does not abort.
    ts::next_tx(&mut scenario, BUYER);
    {
        let mut cert = ts::take_shared<Certificate>(&scenario);
        let mut clock = clock::create_for_testing(ts::ctx(&mut scenario));
        clock::set_for_testing(&mut clock, 6_000);
        expire_certificate(&mut cert, &clock);
        assert!(cert.status == EXPIRED, 301);
        clock::destroy_for_testing(clock);
        ts::return_shared(cert);
    };

    ts::end(scenario);
}

#[test]
#[expected_failure(abort_code = ENotYetExpired)]
fun test_expire_certificate_too_early_aborts() {
    let mut scenario = ts::begin(BUYER);

    ts::next_tx(&mut scenario, PROVIDER);
    {
        register_endpoint(b"e", b"p", ts::ctx(&mut scenario));
    };

    ts::next_tx(&mut scenario, AUDITOR);
    {
        mint_auditor_cap(ts::ctx(&mut scenario));
    };

    ts::next_tx(&mut scenario, AUDITOR);
    {
        let cap = ts::take_from_sender<AuditorCap>(&scenario);
        let mut cert = ts::take_shared<Certificate>(&scenario);
        let endpoint_id = cert.endpoint_id;
        let clock = clock::create_for_testing(ts::ctx(&mut scenario));
        publish_audit(
            &cap, &mut cert, endpoint_id, 1, VERIFIED,
            b"ev", POLICY, b"eval", 10_000_000, &clock, ts::ctx(&mut scenario),
        );
        clock::destroy_for_testing(clock);
        ts::return_shared(cert);
        ts::return_to_sender(&scenario, cap);
    };

    // now (1_000) is well before valid_until_ms (10_000_000) -> must abort.
    ts::next_tx(&mut scenario, BUYER);
    {
        let mut cert = ts::take_shared<Certificate>(&scenario);
        let mut clock = clock::create_for_testing(ts::ctx(&mut scenario));
        clock::set_for_testing(&mut clock, 1_000);
        expire_certificate(&mut cert, &clock);
        clock::destroy_for_testing(clock);
        ts::return_shared(cert);
    };

    ts::end(scenario);
}

#[test]
fun test_seal_approve_allows_cap_holder() {
    let mut scenario = ts::begin(AUDITOR);

    ts::next_tx(&mut scenario, AUDITOR);
    {
        mint_auditor_cap(ts::ctx(&mut scenario));
    };

    // AUDITOR presenting their own cap must not abort.
    ts::next_tx(&mut scenario, AUDITOR);
    {
        let cap = ts::take_from_sender<AuditorCap>(&scenario);
        seal_approve(b"some-probe-pack-id", &cap, ts::ctx(&mut scenario));
        ts::return_to_sender(&scenario, cap);
    };

    ts::end(scenario);
}

#[test]
#[expected_failure(abort_code = ENoAccess)]
fun test_seal_approve_rejects_transferred_cap() {
    let mut scenario = ts::begin(AUDITOR);

    // AUDITOR mints a cap (auditor field = AUDITOR), then gives the object away.
    ts::next_tx(&mut scenario, AUDITOR);
    {
        mint_auditor_cap(ts::ctx(&mut scenario));
    };
    ts::next_tx(&mut scenario, AUDITOR);
    {
        let cap = ts::take_from_sender<AuditorCap>(&scenario);
        transfer::public_transfer(cap, OUTSIDER);
    };

    // OUTSIDER now owns the object but cap.auditor is still AUDITOR -> must abort.
    ts::next_tx(&mut scenario, OUTSIDER);
    {
        let cap = ts::take_from_sender<AuditorCap>(&scenario);
        seal_approve(b"some-probe-pack-id", &cap, ts::ctx(&mut scenario));
        ts::return_to_sender(&scenario, cap);
    };

    ts::end(scenario);
}
