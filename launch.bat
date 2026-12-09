@echo off
:: Live Track Local Launch (Windows CMD wrapper)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0launch.ps1" %*
