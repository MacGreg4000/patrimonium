"""FastAPI dependency injection helpers."""
import json
from datetime import datetime, timezone

from fastapi import Cookie, Depends, Header, HTTPException, Request, status
from sqlalchemy.orm import Session

import auth as auth_utils
from database import get_db
from models import ApiToken, AuditLog, User


def get_current_user(
    access_token: str = Cookie(default=None),
    db: Session = Depends(get_db),
) -> User:
    if not access_token:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Non authentifié")
    payload = auth_utils.decode_token(access_token)
    if not payload or payload.get("type") != "access":
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Token invalide")
    user = db.query(User).filter(User.id == int(payload["sub"]), User.is_active == True).first()  # noqa: E712
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Utilisateur introuvable")
    return user


def require_admin(current_user: User = Depends(get_current_user)) -> User:
    if current_user.role != "ADMIN":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Accès administrateur requis")
    return current_user


def verify_csrf(request: Request, current_user: User = Depends(get_current_user)) -> User:
    """Check X-CSRF-Token header on mutating requests."""
    csrf_token = request.headers.get("X-CSRF-Token", "")
    if not auth_utils.verify_csrf_token(csrf_token, current_user.id):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Token CSRF invalide")
    return current_user


def require_admin_csrf(user: User = Depends(verify_csrf)) -> User:
    if user.role != "ADMIN":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Accès administrateur requis")
    return user


def _api_token_user(authorization: str, db: Session) -> User:
    """Valide un jeton d'API (en-tête `Authorization: Bearer …`) et renvoie son utilisateur.

    Le jeton doit être actif, de portée "read", et son empreinte correspondre.
    Ne vérifie PAS la méthode HTTP : c'est le rôle des deux dépendances ci-dessous.
    """
    scheme, _, raw = authorization.partition(" ")
    if scheme.lower() != "bearer" or not raw.strip():
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED,
                            detail="Jeton d'API manquant")

    token = db.query(ApiToken).filter(
        ApiToken.token_hash == auth_utils.hash_token(raw.strip()),
        ApiToken.revoked == False,  # noqa: E712
    ).first()
    if not token or token.scope != "read":
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED,
                            detail="Jeton d'API invalide ou révoqué")

    user = db.query(User).filter(User.id == token.user_id,
                                 User.is_active == True).first()  # noqa: E712
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED,
                            detail="Utilisateur introuvable")

    token.last_used_at = datetime.now(timezone.utc)
    db.commit()
    return user


def require_read_token(
    request: Request,
    authorization: str = Header(default=""),
    db: Session = Depends(get_db),
) -> User:
    """Jeton d'API pour les routes de LECTURE du connecteur MCP.

    La méthode HTTP doit être GET : même si une route mutante utilisait cette
    dépendance par erreur, elle resterait inaccessible au jeton.
    """
    if request.method != "GET":
        raise HTTPException(status_code=status.HTTP_405_METHOD_NOT_ALLOWED,
                            detail="Jeton en lecture seule : seules les requêtes GET sont permises")
    return _api_token_user(authorization, db)


def require_coffre_token(
    request: Request,
    authorization: str = Header(default=""),
    db: Session = Depends(get_db),
) -> User:
    """Jeton d'API pour l'UNIQUE route d'écriture du connecteur : les entrées et
    sorties de billets dans un coffre (POST /api/mcp/coffres/mouvement).

    Réservé aux comptes administrateurs, comme la saisie dans l'application.
    """
    if request.method != "POST":
        raise HTTPException(status_code=status.HTTP_405_METHOD_NOT_ALLOWED,
                            detail="Méthode non permise")
    user = _api_token_user(authorization, db)
    if user.role != "ADMIN":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN,
                            detail="Accès administrateur requis")
    return user


def log_audit(db: Session, user_id: int, action: str, description: str, request: Request):
    """Write an audit log entry. Call after the DB mutation has been committed."""
    db.add(AuditLog(
        user_id=user_id, action=action, description=description,
        ip_address=request.client.host if request.client else None,
        user_agent=request.headers.get("user-agent") if request else None,
    ))
    db.commit()
