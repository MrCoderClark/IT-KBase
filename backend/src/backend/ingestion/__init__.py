"""Ingest-pipeline helpers that sit alongside the FastAPI ingestion route.

Spec 23 (ADR 0005 Phase 2) moves the parse → extract → validate pipeline
onto Inngest step functions. This package holds the Python-side durability
helpers — currently just a Redis progress publisher that mirrors the
`jobs:{jobId}:events` stream shape the TS SSE route tails.
"""
