FROM node:26

# Optional tools
RUN apt-get update && apt-get install -y \
    git \
    curl \
    ca-certificates \
    mtools \
    xz-utils \
    python3 \
    proot \
    qemu-user \
    e2fsprogs \
    fdisk \
    && rm -rf /var/lib/apt/lists/*

RUN mkdir -p /opt && \
    git clone https://github.com/OpenVPN/easy-rsa.git /opt/easy-rsa && \
    ln -s /opt/easy-rsa/easyrsa3/easyrsa /usr/local/bin/easyrsa