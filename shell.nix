{ pkgs ? import <nixpkgs> {} }:
pkgs.mkShell {
  buildInputs = with pkgs; [
    nodejs
    python3Packages.distutils
    gnumake
    gcc
  ];
  shellHook = ''
    export SESSION_SECRET="$(cat .session-secret)"
    export PATH="$PATH:./bin"
  '';
}
