from __future__ import annotations

import io

from PIL import Image

from app.pipeline.errors import ProviderError
from app.pipeline.providers.base import GeneratedImage

MAX_WIDTH = 1536


def normalise_image(source: bytes | Image.Image) -> GeneratedImage:
    """Decode, shrink and re-encode a provider's image.

    Re-encoding proves the bytes really are an image, strips metadata, and keeps database rows
    small. JPEG is used because Word cannot embed WebP.
    """
    try:
        image = source if isinstance(source, Image.Image) else Image.open(io.BytesIO(source))
        image = image.convert("RGB")
    except (OSError, ValueError, Image.DecompressionBombError) as error:
        raise ProviderError("The image model returned an unreadable image.", retryable=True) from error
    if image.width > MAX_WIDTH:
        image = image.resize((MAX_WIDTH, round(image.height * MAX_WIDTH / image.width)))
    buffer = io.BytesIO()
    image.save(buffer, "JPEG", quality=88, optimize=True)
    return GeneratedImage(buffer.getvalue(), "image/jpeg")
