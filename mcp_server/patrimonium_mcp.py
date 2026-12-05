"""Serveur MCP Patrimonium — lecture, plus les mouvements de billets en coffre.

Expose le patrimoine (portefeuille, crypto, coffres, actifs, réserves) à un
client MCP comme Claude ou Grok Bot. Tous les outils sont en lecture (GET),
sauf `mouvement_coffre`, qui enregistre une entrée ou une sortie de billets
dans un coffre après un récapitulatif et l'accord de l'utilisateur. Rien
d'autre ne peut être modifié, et le coffre à mots de passe n'est atteignable
par aucun outil.

Deux modes (variable MCP_TRANSPORT) :
  - "stdio" (défaut) : lancé en local par le client, jeton dans PATRIMONIUM_TOKEN ;
  - "http" : service distant. Aucun jeton n'est stocké : celui que présente le
    client (`Authorization: Bearer ptm_ro_…`) est transmis tel quel à l'API.

Configuration (variables d'environnement) :
    PATRIMONIUM_URL    ex. http://192.168.0.77:8080
    PATRIMONIUM_TOKEN  mode stdio : jeton créé depuis la page Admin (ptm_ro_…)
    MCP_PORT           mode http : port d'écoute (8090 par défaut)

Lancement : python patrimonium_mcp.py
"""
import os
import sys

import httpx
from mcp.server.fastmcp import FastMCP
from mcp.server.transport_security import TransportSecuritySettings
from mcp.types import ToolAnnotations

BASE_URL = os.getenv("PATRIMONIUM_URL", "").rstrip("/")
HTTP_MODE = os.getenv("MCP_TRANSPORT", "stdio").lower() == "http"
# En mode http, un jeton d'environnement est ignoré : il donnerait accès aux
# données à un client qui n'en présente aucun.
TOKEN = "" if HTTP_MODE else os.getenv("PATRIMONIUM_TOKEN", "")
TOKEN_PREFIX = "ptm_ro_"
TIMEOUT = 30.0

if not BASE_URL or not (HTTP_MODE or TOKEN):
    print("PATRIMONIUM_URL (et PATRIMONIUM_TOKEN en mode stdio) doivent être définis.",
          file=sys.stderr)
    sys.exit(1)

mcp = FastMCP(
    "patrimonium",
    host="0.0.0.0" if HTTP_MODE else "127.0.0.1",
    port=int(os.getenv("MCP_PORT", "8090")),
    stateless_http=True,      # aucune session : survit à un redémarrage
    json_response=True,
    # Le nom d'hôte dépend du proxy (Tailscale) ; l'accès est gardé par le jeton.
    transport_security=TransportSecuritySettings(enable_dns_rebinding_protection=False),
)

# Déclare au client que l'outil ne modifie rien (sinon traité comme une écriture)
LECTURE_SEULE = ToolAnnotations(readOnlyHint=True, destructiveHint=False, openWorldHint=False)


def _token() -> str:
    """Jeton à présenter à l'API : celui du client en http, le nôtre en stdio."""
    if not HTTP_MODE:
        return TOKEN
    request = mcp.get_context().request_context.request
    return _bearer(request.headers.get("authorization", "")) if request else ""


def _bearer(header: str) -> str:
    """Extrait un jeton Patrimonium d'un en-tête Authorization, "" s'il est absent."""
    scheme, _, raw = header.partition(" ")
    raw = raw.strip()
    return raw if scheme.lower() == "bearer" and raw.startswith(TOKEN_PREFIX) else ""


def _get(path: str, **params) -> dict | list:
    """Appelle l'API en lecture. Seul GET est utilisé — le jeton refuse le reste."""
    r = httpx.get(
        f"{BASE_URL}/api/mcp{path}",
        headers={"Authorization": f"Bearer {_token()}"},
        params={k: v for k, v in params.items() if v is not None},
        timeout=TIMEOUT,
    )
    if r.status_code == 401:
        raise RuntimeError("Jeton refusé — il a peut-être été révoqué depuis la page Admin.")
    r.raise_for_status()
    return r.json()


# Seul outil qui écrit : ajoute des billets ou en retire, jamais de suppression
ECRITURE_COFFRE = ToolAnnotations(readOnlyHint=False, destructiveHint=False,
                                  idempotentHint=False, openWorldHint=False)


def _post(path: str, body: dict) -> dict:
    """Appelle l'unique route d'écriture du connecteur."""
    r = httpx.post(
        f"{BASE_URL}/api/mcp{path}",
        headers={"Authorization": f"Bearer {_token()}"},
        json=body,
        timeout=TIMEOUT,
    )
    if r.status_code == 401:
        raise RuntimeError("Jeton refusé — il a peut-être été révoqué depuis la page Admin.")
    if r.status_code in (400, 403, 404, 409):
        # Refus explicite de l'application (sortie trop élevée, coffre inconnu…)
        raise RuntimeError(r.json().get("detail", r.text))
    r.raise_for_status()
    return r.json()


@mcp.tool(annotations=LECTURE_SEULE)
def patrimoine_total() -> dict:
    """Vue d'ensemble du patrimoine : total et répartition par poche.

    Donne le patrimoine total en euros et sa ventilation entre portefeuille
    titres, crypto, liquidités en coffre, actifs physiques et réserves.
    À utiliser pour toute question globale (« combien je vaux », « ma
    répartition », « part de la crypto dans mon patrimoine »).
    """
    return _get("/patrimoine")


@mcp.tool(annotations=LECTURE_SEULE)
def portefeuille() -> dict:
    """Positions du portefeuille titres : actions, ETF, obligations, liquidités.

    Pour chaque position : quantité, prix de revient unitaire, cours actuel,
    montant investi, valeur, plus/moins-value en euros et en pourcentage, et
    la liste de ses achats et ventes.
    Ne contient pas la crypto (outil `crypto`) ni les positions clôturées
    (outil `positions_cloturees`). Pour un historique transversal des
    opérations, utiliser `transactions`.
    """
    return _get("/portefeuille")


@mcp.tool(annotations=LECTURE_SEULE)
def crypto() -> dict:
    """Positions crypto et liquidités disponibles sur les exchanges.

    Une ligne par couple actif/compte (le BTC de Kraken et celui de Bitvavo
    sont distincts, avec des PRU séparés). Inclut les euros non investis qui
    dorment sur chaque exchange. Le détail des trades est dans `transactions`
    (poche="crypto").
    """
    return _get("/crypto")


@mcp.tool(annotations=LECTURE_SEULE)
def coffres() -> dict:
    """Soldes des coffres-forts physiques.

    Renvoie le solde de chaque coffre et le total. Les combinaisons ne sont
    jamais accessibles par ce connecteur.
    """
    return _get("/coffres")


@mcp.tool(annotations=LECTURE_SEULE)
def mouvements(coffre_id: int | None = None, page: int = 1, limit: int = 50) -> dict:
    """Mouvements d'espèces : entrées, sorties et transferts, avec le détail
    des billets. Plus récents d'abord, paginés.

    Args:
        coffre_id: limite à un coffre précis ; tous les coffres si omis.
        page: page à renvoyer (1 = la plus récente). Le champ « total » de la
            réponse permet de savoir s'il reste des pages.
        limit: mouvements par page (100 au maximum).
    """
    return _get("/mouvements", coffre_id=coffre_id, page=page, limit=limit)


@mcp.tool(annotations=LECTURE_SEULE)
def inventaires(coffre_id: int | None = None, page: int = 1, limit: int = 50) -> dict:
    """Inventaires des coffres : comptages physiques avec le détail des coupures.

    Args:
        coffre_id: limite à un coffre précis ; tous les coffres si omis.
        page: page à renvoyer (1 = la plus récente).
        limit: inventaires par page (100 au maximum).
    """
    return _get("/inventaires", coffre_id=coffre_id, page=page, limit=limit)


@mcp.tool(annotations=LECTURE_SEULE)
def transactions(
    position_id: int | None = None,
    ticker: str | None = None,
    sens: str | None = None,
    poche: str | None = None,
    date_debut: str | None = None,
    date_fin: str | None = None,
    inclure_liquidites: bool = False,
    page: int = 1,
    limit: int = 100,
) -> dict:
    """Historique détaillé des achats et ventes : titres ET crypto, positions
    clôturées comprises. Plus récentes d'abord.

    Chaque ligne : date, sens, position, quantité, prix unitaire, frais,
    montant brut et net, plus-value réalisée (ventes).

    Args:
        position_id: limite à une position.
        ticker: limite à un ticker (ex. IWDA.AS, BTC-EUR).
        sens: "achat" ou "vente".
        poche: "titres" ou "crypto".
        date_debut, date_fin: bornes incluses, au format AAAA-MM-JJ.
        inclure_liquidites: inclut les écritures des positions de liquidités
            (Saxo, exchanges), qui suivent un solde et ne sont pas de vraies
            opérations. Exclues par défaut.
        page: page à renvoyer ; le champ « total » indique le nombre de lignes.
        limit: lignes par page (500 au maximum).
    """
    return _get("/transactions", position_id=position_id, ticker=ticker, sens=sens,
                poche=poche, date_debut=date_debut, date_fin=date_fin,
                inclure_liquidites=inclure_liquidites, page=page, limit=limit)


@mcp.tool(annotations=LECTURE_SEULE)
def positions_cloturees() -> dict:
    """Positions archivées (titres et crypto) et leur bilan réalisé :
    investi, produit des ventes, plus-value réalisée, dates.
    """
    return _get("/positions-cloturees")


@mcp.tool(annotations=LECTURE_SEULE)
def actifs_physiques() -> list:
    """Actifs physiques non vendus : immobilier, véhicules, bijoux, métaux…

    Pour chacun : catégorie, valeur estimée, emplacement, coffre de rattachement,
    historique d'événements (achat, évaluations) et liste des documents joints.
    """
    return _get("/actifs")


@mcp.tool(annotations=LECTURE_SEULE)
def actifs_vendus() -> list:
    """Actifs physiques vendus : prix et date de vente, destination des fonds."""
    return _get("/actifs-vendus")


@mcp.tool(annotations=LECTURE_SEULE)
def journal(action: str | None = None, page: int = 1, limit: int = 100) -> dict:
    """Journal d'audit de l'application : connexions, créations, modifications…

    Args:
        action: filtre sur un type d'action (ex. LOGIN, PURCHASE_CREATED).
        page: page à renvoyer (1 = la plus récente).
        limit: entrées par page (500 au maximum).
    """
    return _get("/journal", action=action, page=page, limit=limit)


@mcp.tool(annotations=LECTURE_SEULE)
def reserves() -> dict:
    """Réserves de liquidation de la société.

    Montant constitué par année, déjà libéré, précompte mobilier payé et
    solde encore libérable.
    """
    return _get("/reserves")


@mcp.tool(annotations=LECTURE_SEULE)
def historique(periode: str = "month") -> list:
    """Évolution de la valeur du portefeuille dans le temps.

    Args:
        periode: day, week, month, ytd, year ou max.

    Chaque point donne la valeur, le capital investi et la plus/moins-value
    à cette date. Utile pour les questions de tendance ou de performance.
    """
    if periode not in {"day", "week", "month", "ytd", "year", "max"}:
        raise ValueError("periode doit valoir day, week, month, ytd, year ou max")
    return _get("/historique", period=periode)


@mcp.tool(annotations=ECRITURE_COFFRE)
def mouvement_coffre(coffre: str, sens: str, billets: dict[str, int],
                     note: str | None = None, confirmation: str | None = None) -> dict:
    """Ajoute des billets dans un coffre ou en retire (entrée / sortie d'espèces).

    Exemples : « retire 5 billets de 50 du coffre principal » →
    coffre="principal", sens="sortie", billets={"50": 5} ;
    « ajoute 2 billets de 100 et 3 de 20 au coffre Dressing » →
    coffre="Dressing", sens="entree", billets={"100": 2, "20": 3}.

    TOUJOURS EN DEUX TEMPS :
      1. Appeler SANS `confirmation`. Rien n'est enregistré : la réponse
         contient un récapitulatif (coffre, montant, détail, solde après) et un
         `code_confirmation`. Montrer ce récapitulatif à l'utilisateur et lui
         demander son accord explicite.
      2. Seulement après son « oui », rappeler avec EXACTEMENT les mêmes
         paramètres et `confirmation` = le code reçu. Le mouvement est alors
         enregistré et la réponse donne le nouveau solde.
    Ne jamais enchaîner les deux appels sans l'accord de l'utilisateur.

    Une sortie supérieure au contenu du coffre (montant ou nombre de billets
    d'une coupure) est refusée avec une explication : la transmettre telle
    quelle à l'utilisateur. Pour annuler un mouvement, il faut passer par
    l'application.

    Args:
        coffre: nom du coffre, ou une partie de son nom (« principal »), ou son id.
            L'outil `coffres` donne la liste.
        sens: "entree" (ajout de billets) ou "sortie" (retrait).
        billets: coupure en euros → nombre de billets, par ex. {"50": 5}.
            Coupures possibles : 5, 10, 20, 50, 100, 200, 500.
        note: commentaire facultatif enregistré avec le mouvement.
        confirmation: code reçu lors du premier appel, uniquement après
            l'accord de l'utilisateur.
    """
    return _post("/coffres/mouvement", {
        "coffre": coffre, "sens": sens, "billets": billets,
        "note": note, "confirmation": confirmation,
    })


class RequireBearer:
    """Refuse toute requête HTTP sans jeton Patrimonium, avant même le protocole
    MCP. La validité du jeton est ensuite vérifiée par l'API à chaque appel."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] == "http":
            headers = dict(scope["headers"])
            if not _bearer(headers.get(b"authorization", b"").decode("latin-1")):
                await send({"type": "http.response.start", "status": 401, "headers": [
                    (b"content-type", b"application/json"), (b"www-authenticate", b"Bearer")]})
                await send({"type": "http.response.body", "body": b'{"error":"unauthorized"}'})
                return
        await self.app(scope, receive, send)


if __name__ == "__main__":
    if HTTP_MODE:
        import uvicorn
        uvicorn.run(RequireBearer(mcp.streamable_http_app()),
                    host=mcp.settings.host, port=mcp.settings.port)
    else:
        mcp.run()
