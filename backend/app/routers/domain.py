"""domain.py: exposes the ShopNest company profile and e-commerce taxonomy."""

from fastapi import APIRouter

from app.core.domain import domain_payload

router = APIRouter(tags=["domain"])


@router.get("/domain")
def get_domain():
    """Return COMPANY_PROFILE, intents, categories, payment methods, personas and scenario presets."""
    return domain_payload()
