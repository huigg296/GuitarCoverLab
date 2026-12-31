@echo off
cd /d "%~dp0"
"..\Stem Separation\Runtime\Scripts\python.exe" server.py
if errorlevel 1 pause
