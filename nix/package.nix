# The built web app and the server that serves it, run by Bun. The server has
# no npm dependencies of its own (it shares core/ with the front end);
# node_modules is only needed to build the
# front end.
{
  lib,
  stdenv,
  stdenvNoCC,
  bun,
  makeWrapper,
  version,
}:
let
  root = ../.;
  # What Bun downloads, as one fixed-output derivation. The tree differs per
  # OS even with every optional package fetched (Linux agrees across CPUs),
  # so there is one hash per platform. After changing bun.lock, set them to lib.fakeHash, build on each
  # platform, and paste the hash the error prints.
  nodeModulesHash =
    {
      aarch64-darwin = "sha256-Gr08SBI+MgtdFInQ31wBq+dibVG9TKnjTMuRnofltw4=";
      aarch64-linux = "sha256-hjoDOkgMFlkA0YCUhvv8TFxv0sxx6jG5m3dmgC7KLUc=";
      x86_64-linux = "sha256-hjoDOkgMFlkA0YCUhvv8TFxv0sxx6jG5m3dmgC7KLUc=";
    }
    .${stdenvNoCC.hostPlatform.system};
  nodeModules = stdenvNoCC.mkDerivation {
    # No version in the name: the store path then only changes with bun.lock.
    name = "contrail-node-modules";
    src = lib.fileset.toSource {
      inherit root;
      fileset = lib.fileset.unions [
        (root + "/package.json")
        (root + "/bun.lock")
      ];
    };
    nativeBuildInputs = [ bun ];
    dontConfigure = true;
    buildPhase = ''
      runHook preBuild
      export HOME=$TMPDIR
      bun install --frozen-lockfile --ignore-scripts --no-progress --no-cache --os='*' --cpu='*'
      runHook postBuild
    '';
    installPhase = ''
      runHook preInstall
      mkdir -p $out
      cp -R node_modules $out/
      runHook postInstall
    '';
    dontFixup = true;
    outputHashMode = "recursive";
    outputHashAlgo = "sha256";
    outputHash = nodeModulesHash;
  };
in
stdenv.mkDerivation {
  pname = "contrail";
  inherit version;
  src = lib.fileset.toSource {
    inherit root;
    fileset = lib.fileset.unions [
      (root + "/package.json")
      (root + "/bun.lock")
      (root + "/vite.config.js")
      (root + "/index.html")
      (root + "/public")
      (root + "/core")
      (root + "/src")
      (root + "/server")
      (root + "/config.example.json")
    ];
  };
  nativeBuildInputs = [
    bun
    makeWrapper
  ];
  dontConfigure = true;
  buildPhase = ''
    runHook preBuild
    export HOME=$TMPDIR
    cp -R ${nodeModules}/node_modules node_modules
    chmod -R u+w node_modules
    # The bundler's native addons are prebuilt against glibc and want libstdc++.
    ${lib.optionalString stdenv.hostPlatform.isLinux "export LD_LIBRARY_PATH=${
      lib.makeLibraryPath [ stdenv.cc.cc.lib ]
    }"}
    bun --bun node_modules/vite/bin/vite.js build
    runHook postBuild
  '';
  installPhase = ''
    runHook preInstall
    mkdir -p $out/share/contrail $out/bin
    cp -R dist server core config.example.json package.json $out/share/contrail/
    makeWrapper ${lib.getExe bun} $out/bin/contrail \
      --add-flags "$out/share/contrail/server/index.js"
    runHook postInstall
  '';
  meta = {
    description = "The air traffic over a place, drawn as the sky seen from where you stand";
    homepage = "https://github.com/noaahh/contrail";
    license = lib.licenses.mit;
    mainProgram = "contrail";
    platforms = lib.platforms.unix;
  };
}
