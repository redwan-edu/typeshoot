import * as THREE from "three";
import React from "react";
import { useGraph } from "@react-three/fiber";
import { useGLTF, useAnimations } from "@react-three/drei";
import { GLTF, SkeletonUtils } from "three-stdlib";

type ActionName = "ANIMATION ZOMBIE";

interface GLTFAction extends THREE.AnimationClip {
  name: ActionName;
}

type GLTFResult = GLTF & {
  nodes: {
    Object_6: THREE.SkinnedMesh;
    Object_7: THREE.SkinnedMesh;
    Object_9: THREE.SkinnedMesh;
    Object_11: THREE.SkinnedMesh;
    _rootJoint: THREE.Bone;
  };
  materials: {
    ["Scene_-_Root"]: THREE.MeshStandardMaterial;
  };
  animations: GLTFAction[];
};

export function Model(props: React.JSX.IntrinsicElements["group"]) {
  const group = React.useRef<THREE.Group>(null);
  const { scene, animations } = useGLTF(
    "/3D-animation/zombie_walk_test-transformed.glb",
  );
  const clone = React.useMemo(() => SkeletonUtils.clone(scene), [scene]);
  const { nodes, materials } = useGraph(clone) as unknown as GLTFResult;
  const { actions } = useAnimations(animations, group);

  React.useEffect(() => {
    const action = actions["ANIMATION ZOMBIE"];
    if (action) {
      action.reset().fadeIn(0.2).play();
    }
    return () => {
      action?.fadeOut(0.2);
    };
  }, [actions]);

  return (
    <group ref={group} {...props} scale={[5.4, 5.4, 5.4]} dispose={null}>
      <group name="Sketchfab_Scene">
        <primitive object={nodes._rootJoint} />
        <skinnedMesh
          name="Object_6"
          geometry={nodes.Object_6.geometry}
          material={materials["Scene_-_Root"]}
          skeleton={nodes.Object_6.skeleton}
          scale={0.017}
        />
        <skinnedMesh
          name="Object_7"
          geometry={nodes.Object_7.geometry}
          material={materials["Scene_-_Root"]}
          skeleton={nodes.Object_7.skeleton}
          scale={0.017}
        />
        <skinnedMesh
          name="Object_9"
          geometry={nodes.Object_9.geometry}
          material={materials["Scene_-_Root"]}
          skeleton={nodes.Object_9.skeleton}
          scale={0.017}
        />
        <skinnedMesh
          name="Object_11"
          geometry={nodes.Object_11.geometry}
          material={materials["Scene_-_Root"]}
          skeleton={nodes.Object_11.skeleton}
          scale={0.017}
        />
      </group>
    </group>
  );
}

useGLTF.preload("/3D-animation/zombie_walk_test-transformed.glb");
