from ctypes import WinDLL, WinError, create_string_buffer, wintypes
from pathlib import Path
import shutil
import struct
import sys


def embed(source: Path, destination: Path, icon: Path) -> None:
    data = icon.read_bytes()
    reserved, kind, count = struct.unpack_from("<HHH", data)
    if reserved or kind != 1 or not count:
        raise ValueError("Invalid ICO directory")
    group = bytearray(data[:6])
    images = []
    for index in range(count):
        offset = 6 + index * 16
        length, start = struct.unpack_from("<II", data, offset + 8)
        image = data[start:start + length]
        if len(image) != length:
            raise ValueError("Truncated icon image")
        resource_id = index + 1
        group.extend(data[offset:offset + 12])
        group.extend(struct.pack("<H", resource_id))
        images.append((resource_id, image))

    shutil.copyfile(source, destination)
    kernel = WinDLL("kernel32", use_last_error=True)
    kernel.BeginUpdateResourceW.argtypes = (wintypes.LPCWSTR, wintypes.BOOL)
    kernel.BeginUpdateResourceW.restype = wintypes.HANDLE
    kernel.UpdateResourceW.argtypes = (
        wintypes.HANDLE, wintypes.LPVOID, wintypes.LPVOID, wintypes.WORD,
        wintypes.LPVOID, wintypes.DWORD,
    )
    kernel.UpdateResourceW.restype = wintypes.BOOL
    kernel.EndUpdateResourceW.argtypes = (wintypes.HANDLE, wintypes.BOOL)
    kernel.EndUpdateResourceW.restype = wintypes.BOOL

    handle = kernel.BeginUpdateResourceW(str(destination), False)
    if not handle:
        raise WinError()
    completed = False
    try:
        for resource_type, resource_id, contents in [
            *((3, resource_id, image) for resource_id, image in images),
            (14, 1, bytes(group)),
        ]:
            payload = create_string_buffer(contents)
            if not kernel.UpdateResourceW(handle, resource_type, resource_id, 0, payload, len(contents)):
                raise WinError()
        completed = True
    finally:
        success = kernel.EndUpdateResourceW(handle, not completed)
        if completed and not success:
            raise WinError()

    kernel.LoadLibraryExW.argtypes = (wintypes.LPCWSTR, wintypes.HANDLE, wintypes.DWORD)
    kernel.LoadLibraryExW.restype = wintypes.HMODULE
    kernel.FindResourceW.argtypes = (wintypes.HMODULE, wintypes.LPVOID, wintypes.LPVOID)
    kernel.FindResourceW.restype = wintypes.HRSRC
    kernel.FreeLibrary.argtypes = (wintypes.HMODULE,)
    module = kernel.LoadLibraryExW(str(destination), None, 2)
    if not module:
        raise WinError()
    try:
        if not kernel.FindResourceW(module, 1, 14):
            raise WinError()
        print(f"Verified executable icon with {count} sizes")
    finally:
        kernel.FreeLibrary(module)


embed(*(Path(arg).resolve() for arg in sys.argv[1:]))
