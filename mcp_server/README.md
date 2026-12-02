# Connecteur MCP Patrimonium — lecture seule

Permet d'interroger son patrimoine depuis Claude, sans ouvrir l'application.

## Ce que le connecteur peut et ne peut pas faire

Il ne peut **que lire**, et c'est garanti par construction, pas par convention :

- le jeton a une portée `read` et la dépendance qui le valide **refuse toute
  requête autre que GET** — même si une route mutante l'utilisait par erreur ;
- les outils exposés tapent uniquement sur `/api/mcp/*`, un routeur séparé qui
  ne contient aucune écriture ;
- le **coffre à mots de passe**, les fichiers chiffrés et les **combinaisons de
  coffres** ne sont exposés par aucun outil.

## Installation

1. Crée un jeton depuis **Admin → Connecteur MCP**. Il n'est affiché
   qu'une seule fois : seule son empreinte SHA-256 est conservée en base.

2. Installe les dépendances. Python **3.10 minimum** est requis par le paquet
   `mcp` (le `python3` fourni avec macOS est en 3.9 : utilise une version plus récente,
   par exemple celle de Homebrew) :

   ```bash
   /opt/homebrew/opt/python@3.12/bin/python3.12 -m venv .venv
   .venv/bin/pip install -r requirements.txt
   ```

3. Déclare le serveur auprès de Claude Code :

   ```bash
   claude mcp add patrimonium \
     --env PATRIMONIUM_URL=http://192.168.0.77:8080 \
     --env PATRIMONIUM_TOKEN=ptm_ro_xxxxx \
     -- /chemin/vers/mcp_server/.venv/bin/python /chemin/vers/mcp_server/patrimonium_mcp.py
   ```

## Accès distant (Grok Bot, via Tailscale)

Le service `mcp` de `docker-compose.yml` expose le même connecteur en HTTP. Il
ne stocke **aucun jeton** : celui que présente le client est transmis à l'API,
et une requête sans jeton est refusée d'emblée. Il n'écoute que sur la machine
hôte ; `tailscale serve` le publie en HTTPS sur le tailnet, jamais sur Internet
(ne pas utiliser `tailscale funnel`) :

```bash
sudo tailscale serve --bg --https=8443 http://127.0.0.1:8090
```

Côté client : URL `https://<nas>.<tailnet>.ts.net:8443/mcp`, en-tête
`Authorization: Bearer ptm_ro_…`, avec un jeton propre à chaque client.
Limiter l'appareil du client à ce seul port dans la politique d'accès Tailscale.

## Outils disponibles

| Outil | Réponse |
|---|---|
| `patrimoine_total` | Total et répartition par poche |
| `portefeuille` | Positions titres, PRU, P&L, achats et ventes |
| `crypto` | Positions crypto et liquidités des exchanges |
| `transactions` | Tous les achats et ventes (titres + crypto, clôturées comprises), filtrables et paginés |
| `positions_cloturees` | Positions archivées et leur plus-value réalisée |
| `coffres` | Soldes des coffres (jamais les combinaisons) |
| `mouvements` | Entrées, sorties et transferts d'espèces, paginés |
| `inventaires` | Comptages des coffres avec le détail des coupures |
| `actifs_physiques` | Immobilier, véhicules, bijoux… avec événements et documents |
| `actifs_vendus` | Actifs physiques vendus |
| `reserves` | Réserves de liquidation |
| `historique` | Évolution de la valeur du portefeuille |
| `journal` | Journal d'audit (hors événements du coffre à mots de passe et des combinaisons) |

Restent volontairement hors de portée : le coffre à mots de passe, les
combinaisons de coffres, les clés API des exchanges, les jetons et secrets 2FA,
et le contenu des documents chiffrés (seuls leurs noms et métadonnées sont visibles).

## Révocation

Un jeton se révoque depuis **Admin → Connecteur MCP** : l'effet est immédiat,
le connecteur reçoit alors une erreur explicite.

## Sécurité du transport

Le jeton transite en clair si l'application est servie en HTTP. Sur un réseau
local de confiance c'est acceptable ; en dehors, passe l'application derrière
HTTPS avant d'exposer le connecteur.
