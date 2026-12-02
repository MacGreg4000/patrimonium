FROM python:3.12-slim

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY patrimonium_mcp.py .

# Les droits de l'hôte sont conservés par COPY : sur un NAS, le fichier peut être
# illisible pour l'utilisateur non privilégié.
RUN chmod 644 patrimonium_mcp.py && useradd --system --no-create-home mcpuser
USER mcpuser

EXPOSE 8090

CMD ["python", "patrimonium_mcp.py"]
