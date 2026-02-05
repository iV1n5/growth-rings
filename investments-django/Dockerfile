# Use slim for smaller image
FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1
ENV PYTHONUNBUFFERED=1

# Create non-root user for security
RUN useradd -m -u 1000 django && \
    apt-get update && \
    apt-get install -y --no-install-recommends \
    gcc \
    build-essential \
    libc-dev \
    texlive-latex-base \
    texlive-latex-extra \
    texlive-lang-german \
    latexmk \
    && apt-get clean \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

EXPOSE 8000

# Copy project files and set ownership
COPY --chown=django:django . .

# Make entrypoint executable
RUN chmod +x ./entrypoint.sh

# Create necessary directories with correct permissions
RUN mkdir -p /app/media /app/upload /app/static /app/logs && \
    chown -R django:django /app

# Switch to non-root user
USER django

ENTRYPOINT ["./entrypoint.sh"]