"""Fixed-response throwaway WebSocket endpoint; no remote desktop or file access."""
import asyncio

from websockets.asyncio.server import serve


async def ping_once(conn):
    try:
        message = await asyncio.wait_for(conn.recv(), timeout=6)
        if message != "nayla-vpc-ping-v1":
            await conn.close(1008, "Not allowed")
            return
        await conn.send("nayla-vpc-pong-v1")
        await conn.close(1000, "Complete")
    except (TimeoutError, ValueError):
        await conn.close(1008, "Invalid request")


async def main():
    async with serve(ping_once, "127.0.0.1", 18761, max_size=128, max_queue=1,
                     compression=None, open_timeout=3, close_timeout=1, ping_interval=None):
        await asyncio.sleep(360)


if __name__ == "__main__":
    asyncio.run(main())
