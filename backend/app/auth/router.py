from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import limits
from app.core.db import get_db
from app.core.deps import get_current_user
from app.core.security import create_access_token, decode_token
from app.core.totp import provisioning_uri
from app.users import service
from app.users.models import User
from app.users.schemas import (
    LoginRequest,
    LoginResponse,
    TotpCode,
    TotpDisableRequest,
    TotpLoginRequest,
    TotpSetupResponse,
    UserCreate,
    UserRead,
)

# The HTTP layer, and the only place in the auth flow that knows status codes
# exist. It calls downward into the service and translates what comes back.
# Keeping it thin is the point: if logic starts appearing here, it belongs in
# service.py where it can be tested without a request.

router = APIRouter(prefix="/auth", tags=["auth"])


@router.post(
    "/register",
    response_model=UserRead,
    status_code=status.HTTP_201_CREATED,
)
async def register(data: UserCreate, request: Request, db: AsyncSession = Depends(get_db)) -> UserRead:
    """Create an account.

    response_model=UserRead is what strips hashed_password from the User the
    service returns. Without it this endpoint would publish a hash.

    201 rather than 200, because a new resource exists afterwards.
    """
    # Every attempt counts: this slows scripted sign-ups, and slows using the
    # 409 below to check which addresses are registered.
    wait = limits.register_limiter.hit(limits.client_ip(request))
    if wait is not None:
        raise limits.too_many(wait, "sign-up attempts")
    try:
        return await service.create_user(db, data)
    except service.EmailAlreadyExists:
        # The service raised a domain error with no idea what HTTP is. Turning
        # it into a status code is this layer's job.
        #
        # 409 Conflict does tell an attacker the address is registered. That
        # is accepted here: any register form that refuses duplicates leaks
        # the same fact, and hiding it would mean lying to a real user about
        # whether their signup worked.
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists",
        ) from None


@router.post("/login", response_model=LoginResponse)
async def login(data: LoginRequest, request: Request, db: AsyncSession = Depends(get_db)) -> LoginResponse:
    """Exchange an email and password for a token."""
    # Both limits before any lookup, so a blocked answer is the same, and as
    # fast, whether or not the email exists. See app/auth/limits.py.
    email = data.email.lower()
    ip_key = (email, limits.client_ip(request))
    wait = limits.login_ip_limiter.hit(ip_key)
    if wait is not None:
        raise limits.too_many(wait, "sign-in attempts")
    wait = limits.login_email_limiter.hit(email)
    if wait is not None:
        limits.login_ip_limiter.refund(ip_key)
        raise limits.too_many(wait, "sign-in attempts")

    user = await service.authenticate_user(db, data.email, data.password)

    if user is None:
        # One message for a wrong password and for an email that does not
        # exist. Two different messages here would undo the timing work in
        # service.authenticate_user by leaking the same fact in plain text.
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect email or password",
            # The standard header for a bearer scheme. Clients use it to tell
            # "you are not logged in" apart from "you may not do that".
            headers={"WWW-Authenticate": "Bearer"},
        )

    # The password was right, so this was not a failed guess.
    limits.login_ip_limiter.forget(ip_key)
    limits.login_email_limiter.refund(email)

    if not user.is_active:
        # Deliberately distinct from the 401 above, and it does confirm the
        # account exists. The trade is that a disabled user otherwise sees
        # "incorrect password" and retypes it forever. Swap this for the same
        # 401 if enumeration matters more than that.
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This account is disabled",
        )

    if user.totp_enabled:
        # The password was right but it is not enough. No access token is
        # issued here. The pending token only says who is asking, expires in
        # five minutes, and decode_token refuses it anywhere an access token
        # is required.
        return LoginResponse(
            mfa_required=True,
            pending_token=create_access_token(user.id, token_type="pending_2fa"),
        )

    return LoginResponse(
        mfa_required=False,
        access_token=create_access_token(user.id),
    )


@router.post("/2fa/setup", response_model=TotpSetupResponse)
async def totp_setup(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> TotpSetupResponse:
    """Start 2FA setup. Generates a secret and returns a QR payload.

    Authenticated, because the response carries the secret in clear text.
    2FA is not on when this returns, /2fa/verify is what switches it on.
    """
    try:
        secret = await service.start_totp_setup(db, user)
    except service.TotpAlreadyEnabled:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Two-factor authentication is already enabled",
        ) from None

    return TotpSetupResponse(
        provisioning_uri=provisioning_uri(secret, user.email),
        secret=secret,
    )


@router.post("/2fa/verify", response_model=UserRead)
async def totp_verify(
    data: TotpCode,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> User:
    """Confirm the first code and enable 2FA.

    Proves the app was actually paired before the account starts depending on
    it. Returns the updated user, so a client sees totp_enabled turn true.
    """
    try:
        ok = await service.confirm_totp_setup(db, user, data.code)
    except service.TotpNotStarted:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Call /auth/2fa/setup first",
        ) from None

    if not ok:
        # 400, not 401. The caller is logged in; only the code was wrong. A
        # 401 means "this token is no good", which would tell a client to log
        # the user out over a typo. /2fa/login keeps 401, because there the
        # caller is not logged in yet.
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid code",
        )

    return user


@router.post("/2fa/disable", response_model=UserRead)
async def totp_disable(
    data: TotpDisableRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> User:
    """Turn 2FA off. Needs the password and a current code.

    Returns the updated user, so a client sees totp_enabled turn false.
    """
    # Stops a stolen session from guessing its way to removing the second factor.
    wait = limits.totp_disable_limiter.hit(user.id)
    if wait is not None:
        raise limits.too_many(wait, "wrong attempts")
    try:
        ok = await service.disable_totp(db, user, data.password, data.code)
    except service.TotpNotEnabled:
        limits.totp_disable_limiter.refund(user.id)
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Two-factor authentication is not enabled",
        ) from None

    if not ok:
        # 400 for the same reason as /2fa/verify: the caller is signed in and
        # only the input was wrong. One message for both fields, so the
        # endpoint cannot be used to test passwords on their own.
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Wrong password or code",
        )

    limits.totp_disable_limiter.forget(user.id)
    return user


@router.post("/2fa/login", response_model=LoginResponse)
async def totp_login(
    data: TotpLoginRequest,
    db: AsyncSession = Depends(get_db),
) -> LoginResponse:
    """Step two of login. Pending token plus a code, for a real token.

    Not protected by get_current_user, because the caller is not authenticated
    yet. The pending token is read directly, and decode_token is told to
    accept only that type, so an access token cannot be replayed here.
    """
    subject = decode_token(data.pending_token, expected_type="pending_2fa")

    if subject is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired session, sign in again",
            headers={"WWW-Authenticate": "Bearer"},
        )

    # Five wrong codes and this pending token is dead, with the same answer
    # as an expired one: the user signs in again for a new token.
    wait = limits.totp_token_limiter.hit(data.pending_token)
    if wait is not None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired session, sign in again",
            headers={"WWW-Authenticate": "Bearer"},
        )
    # Also per user, since anyone with the password can get a new token. Only
    # someone who already knows the password can trigger this one.
    wait = limits.totp_user_limiter.hit(int(subject))
    if wait is not None:
        limits.totp_token_limiter.refund(data.pending_token)
        raise limits.too_many(wait, "wrong codes")

    user = await service.get_user_by_id(db, int(subject))

    # Re-checked rather than trusted from step one. The five minute window is
    # long enough for an account to be deleted or disabled in between.
    if user is None or not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired session, sign in again",
            headers={"WWW-Authenticate": "Bearer"},
        )

    if not await service.verify_totp_login(db, user, data.code):
        # Same message whether the code was wrong or 2FA was turned off since
        # the pending token was issued.
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid code",
        )

    limits.totp_user_limiter.forget(user.id)
    return LoginResponse(
        mfa_required=False,
        access_token=create_access_token(user.id),
    )
