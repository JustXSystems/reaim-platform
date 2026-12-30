# Only the Python packages. The code is mounted from the release, so this is rebuilt when requirements change.
FROM python:3.12-slim
COPY requirements.txt /tmp/requirements.txt
RUN pip install --no-cache-dir -r /tmp/requirements.txt
