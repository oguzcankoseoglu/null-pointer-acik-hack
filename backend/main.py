"""Null Pointer local API. Only an explicit attribution request leaves this app."""

import json
import os
import re
import unicodedata

from flask import Flask, jsonify, request
import requests
from werkzeug.exceptions import BadRequest, HTTPException, MethodNotAllowed, UnsupportedMediaType

if __package__:
    from .language import local_model, summarize, words
else:
    from language import local_model, summarize, words

app = Flask(__name__, static_url_path="", static_folder="public")
app.config["MAX_CONTENT_LENGTH"] = 64 * 1024
# App Engine routes its configured domains. A local server should accept
# requests only through the loopback names used by the desk and extension.
if os.environ.get("GAE_ENV") != "standard":
    app.config["TRUSTED_HOSTS"] = ["127.0.0.1", "localhost", "[::1]"]
app.json.ensure_ascii = False

WIKIQUOTE_URL = "https://tr.wikiquote.org/w/api.php"
USER_AGENT = "NullPointer/1.0 (https://github.com/oguzcankoseoglu/null-pointer-acik-hack)"


@app.before_request
def check_request():
    # The catch-all public file route would otherwise shadow Flask's 405.
    if request.endpoint == "static" and request.path in {"/suggest", "/summary", "/paraphrase"}:
        raise MethodNotAllowed(valid_methods=["POST"])
    # A browser can issue simple text/plain requests without a preflight.
    # Refuse unrelated sites before a request can trigger a Wikiquote lookup.
    origin = request.headers.get("Origin")
    if request.method == "POST":
        extension = re.fullmatch(r"chrome-extension://[a-p]{32}", origin or "")
        if not extension and ((origin is not None and origin != request.host_url.rstrip("/")) or
                              request.headers.get("Sec-Fetch-Site") == "cross-site"):
            return jsonify(error="Use the local page or Chrome extension."), 403


@app.after_request
def response_headers(response):
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
    response.headers["Content-Security-Policy"] = (
        "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; "
        "object-src 'none'; form-action 'self'; connect-src 'self'"
    )
    if request.method == "POST":
        response.headers["Cache-Control"] = "no-store"
    return response


@app.errorhandler(HTTPException)
def http_error(error):
    # Keep useful headers such as Allow on a 405. Never include a traceback.
    response = error.get_response()
    message = {
        413: "Request too large. Send at most 64 KiB.",
        500: "The service could not process this request.",
    }.get(error.code, error.description)
    response.set_data(app.json.dumps({"error": message}))
    response.mimetype = "application/json"
    return response


def text_object(pairs):
    """Validate the field list before JSON collapses duplicate names."""
    if len(pairs) != 1 or pairs[0][0] != "text" or not isinstance(pairs[0][1], str):
        raise BadRequest("Provide exactly one text string.")
    return dict(pairs)


def request_text(limit=10_000):
    if request.mimetype != "text/plain" and not request.is_json:
        raise UnsupportedMediaType("Use text/plain or application/json with a text field.")
    charset = request.mimetype_params.get("charset", "utf-8").lower()
    if charset not in {"utf8", "utf-8"}:
        raise UnsupportedMediaType("Send UTF-8 text.")
    try:
        text = request.get_data(cache=False).decode("utf-8-sig")
        if request.is_json:
            body = json.loads(text, object_pairs_hook=text_object)
            if not isinstance(body, dict):
                raise BadRequest("Provide a JSON object with a text string.")
            text = body["text"]
            text.encode("utf-8")  # JSON escapes may contain unpaired surrogates
    except (ValueError, RecursionError) as error:
        raise BadRequest("Check the UTF-8 encoding and JSON syntax.") from error
    if len(text) > limit:
        raise BadRequest(f"Use at most {limit} characters.")
    if "\x00" in text or not words(text):
        raise BadRequest("Enter at least one word of text.")
    return text.strip()


@app.get("/")
def homepage():
    return app.send_static_file("homepage.html")


@app.post("/suggest")
def suggest():
    text = request_text()
    try:
        model = local_model()
    except (OSError, ValueError):
        return jsonify(error="The local training corpus is unavailable."), 503
    return jsonify(model.predict(text))


@app.post("/summary")
def summary():
    return jsonify(summary=summarize(request_text()))


def wikiquote_title(text):
    # Search main-space pages for the phrase. A page title is a possible source,
    # never proof of authorship. Keep search terms within the quoted phrase.
    phrase = " ".join(text.replace('"', ' ').split())
    params = {
        "action": "query", "format": "json", "formatversion": 2,
        "list": "search", "srnamespace": 0, "srlimit": 1,
        "srprop": "", "srsearch": f'"{phrase}"',
    }
    with requests.get(
        WIKIQUOTE_URL, params=params, headers={"User-Agent": USER_AGENT},
        timeout=(3, 5), allow_redirects=False, stream=True,
    ) as response:
        if response.status_code != 200:
            raise ValueError("Unexpected status")
        payload = bytearray()
        for block in response.iter_content(chunk_size=4096):
            if len(payload) + len(block) > 64 * 1024:
                raise ValueError("Oversized response")
            payload.extend(block)
    data = json.loads(payload)
    results = data["query"]["search"]
    if not isinstance(results, list):
        raise ValueError("Invalid search response")
    if not results:
        return None
    title = results[0]["title"]
    if not isinstance(title, str) or not title.strip() or len(title) > 300:
        raise ValueError("Invalid page title")
    if any(unicodedata.category(char) in {"Cc", "Cf", "Cs"} for char in title):
        raise ValueError("Invalid page title")
    title.encode("utf-8")
    return title.strip()


@app.post("/paraphrase")
def paraphrase():
    text = request_text(limit=300)
    try:
        title = wikiquote_title(text)
    except requests.Timeout:
        return jsonify(error="Wikiquote timed out. Try again later."), 504
    except (requests.RequestException, ValueError, KeyError, IndexError, TypeError, RecursionError):
        return jsonify(error="Wikiquote is unavailable. Try again later."), 502
    if not title:
        return jsonify(error="No matching Turkish Wikiquote page found."), 404
    return jsonify(paraphrase=title)


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=5000, debug=False)
