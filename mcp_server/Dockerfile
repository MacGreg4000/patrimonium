FROM python:3.12-slim

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY patrimonium_mcp.py .

RUN useradd --system --no-create-home mcpuser
USER mcpuser

EXPOSE 8090

CMD ["python", "patrimonium_mcp.py"]
